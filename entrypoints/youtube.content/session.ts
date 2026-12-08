import { readCachedCues, writeCachedCues } from "@/lib/cache"
import { cuesFromChat, cuesFromComments, cuesFromMatches, type Cue } from "@/lib/cues"
import { buildKeywordIndex, matchByKeywords } from "@/lib/matching/keywords"
import { mergeMatches, selectForOnDevice } from "@/lib/matching/merge"
import { matchOnDevice, onDeviceStatus, type OnDeviceCheck } from "@/lib/matching/on-device"
import { matchCandidates, type CommentMatch } from "@/lib/matching/types"
import { buildWindows } from "@/lib/matching/windows"
import { idleStatus, type VideoStatus } from "@/lib/messages"
import type { MatchingMode, Settings } from "@/lib/settings"
import { parseChatReplayPage, type ChatMessage } from "@/lib/youtube/chat"
import type { InnertubeClient } from "@/lib/youtube/client"
import { parseCommentsPage, type VideoComment } from "@/lib/youtube/comments"
import { buildTranscriptParams, parseTranscript } from "@/lib/youtube/transcript"
import { parseWatchNext } from "@/lib/youtube/watch"

const CHAT_LOOKAHEAD_SECONDS = 120
const ON_DEVICE_CHECK_TIMEOUT_MS = 20_000

const ON_DEVICE_REASON: Record<OnDeviceCheck, string> = {
  available: "ready",
  downloadable: "the model isn't downloaded yet",
  downloading: "the model is still downloading",
  unavailable: "Chrome says this device can't run it",
  missing: "the Prompt API isn't exposed to this page",
  timeout: "Chrome didn't answer within 20 seconds",
  error: "Chrome reported an error",
}
const CHAT_SEEK_JUMP_SECONDS = 300

/**
 * Loads everything for one video: comment pages, the transcript for matching,
 * and live chat replay on demand. Calls `onChange` whenever cues or status change.
 */
export class VideoSession {
  readonly status: VideoStatus
  private commentCues: Cue[] = []
  private chatMessages = new Map<string, ChatMessage>()
  private chatNextToken: string | undefined
  private chatSeekToken: string | undefined
  private chatLoadedUntil = 0
  private chatLoading = false
  private readonly abort = new AbortController()
  private onDeviceCheck: Promise<OnDeviceCheck | null> = Promise.resolve(null)

  constructor(
    readonly videoId: string,
    private readonly settings: Settings,
    private readonly client: InnertubeClient,
    private readonly onChange: () => void,
  ) {
    this.status = { ...idleStatus, videoId, counts: { ...idleStatus.counts } }
  }

  get cues(): Cue[] {
    if (!this.settings.chatReplay || this.chatMessages.size === 0) return this.commentCues
    return [...this.commentCues, ...cuesFromChat([...this.chatMessages.values()])]
  }

  dispose() {
    this.abort.abort()
  }

  private update(patch: Partial<VideoStatus>) {
    Object.assign(this.status, patch)
    this.onChange()
  }

  async start() {
    const { signal } = this.abort
    try {
      this.update({ phase: "loading" })
      // Ask early but only wait for the answer when matching starts, after the comments load.
      this.onDeviceCheck =
        this.settings.matching === "on-device" ? onDeviceStatus(ON_DEVICE_CHECK_TIMEOUT_MS) : Promise.resolve(null)
      const watch = parseWatchNext(await this.client.post("next", { videoId: this.videoId }, signal))
      this.chatNextToken = watch.chatReplayToken

      const cached = await readCachedCues(this.videoId, this.settings.matching, this.settings.commentPages)
      if (cached) {
        this.commentCues = cached.cues
        this.update({
          phase: "ready",
          matcher: cached.matcher,
          counts: { ...this.status.counts, ...countCues(cached.cues) },
          note: "Loaded from cache",
        })
        return
      }

      const comments = await this.loadComments(watch.commentsToken, signal)
      const timestampCues = cuesFromComments(comments)
      this.commentCues = timestampCues
      this.update({ counts: { ...this.status.counts, ...countCues(timestampCues), scanned: comments.length } })

      const matcher = await this.match(comments, watch.transcriptParams, timestampCues, signal)
      this.update({ phase: "ready", matcher, progress: null })
      await writeCachedCues(this.videoId, this.settings.matching, this.settings.commentPages, this.commentCues, matcher)
    } catch (error) {
      if (signal.aborted) return
      this.update({ phase: "error", note: error instanceof Error ? error.message : String(error) })
    }
  }

  private async loadComments(firstToken: string | undefined, signal: AbortSignal) {
    const comments: VideoComment[] = []
    let token = firstToken
    for (let page = 0; page < this.settings.commentPages && token; page++) {
      const json = await this.client.post("next", { continuation: token }, signal)
      const parsed = parseCommentsPage(json, this.videoId)
      comments.push(...parsed.comments)
      token = parsed.nextToken
      this.commentCues = cuesFromComments(comments)
      this.update({ counts: { ...this.status.counts, ...countCues(this.commentCues), scanned: comments.length } })
    }
    return comments
  }

  private async match(
    comments: VideoComment[],
    transcriptParams: string | undefined,
    timestampCues: Cue[],
    signal: AbortSignal,
  ): Promise<MatchingMode> {
    const mode = this.settings.matching
    const candidates = matchCandidates(comments)
    if (mode === "off" || candidates.length === 0) return "off"

    this.update({ phase: "matching" })
    const transcript = parseTranscript(
      await this.client
        .post("get_panel", {
          panelId: "PAmodern_transcript_view",
          params: transcriptParams ?? buildTranscriptParams(this.videoId),
        }, signal)
        .catch(() => null),
    )
    if (transcript.length === 0) {
      this.update({ note: "No transcript for this video, so only timestamped comments appear" })
      return "off"
    }
    const index = buildKeywordIndex(buildWindows(transcript))
    const publish = (matches: CommentMatch[]) => {
      this.commentCues = [...timestampCues, ...cuesFromMatches(matches)]
      this.update({ counts: { ...this.status.counts, matched: matches.length } })
    }

    // Keyword matches take milliseconds, so they go on screen straight away.
    const keywordMatches = matchByKeywords(index, candidates)
    publish(keywordMatches)
    if (mode === "keywords") return "keywords"
    const onDevice = await this.onDeviceCheck
    this.update({ onDevice })
    if (onDevice !== "available") {
      this.update({ note: `Gemini Nano isn't available on this page (${ON_DEVICE_REASON[onDevice ?? "error"]}), so keywords were used` })
      return "keywords"
    }

    // Gemini Nano then checks the comments keywords missed or placed weakly, and its verdicts replace theirs.
    const toCheck = selectForOnDevice(candidates, keywordMatches)
    if (toCheck.length === 0) return "keywords"
    const verdicts = new Map<string, CommentMatch | null>()
    const started = performance.now()
    this.update({ progress: { done: 0, total: toCheck.length } })
    try {
      await matchOnDevice({
        index,
        comments: toCheck,
        signal,
        onBatch: ({ checked, matches }, done, total) => {
          for (const comment of checked) verdicts.set(comment.id, null)
          for (const match of matches) verdicts.set(match.comment.id, match)
          publish(mergeMatches(keywordMatches, verdicts))
          this.update({ progress: { done, total } })
        },
      })
      const seconds = Math.round((performance.now() - started) / 1000)
      this.update({ note: `Gemini Nano checked ${toCheck.length} comments in ${seconds} s` })
      return "on-device"
    } catch (error) {
      if (signal.aborted) throw error
      const reason = error instanceof Error ? error.message : "unknown error"
      this.update({ note: `On-device AI stopped (${reason}), so the rest were matched by keywords` })
      return "keywords"
    }
  }

  /** Loads live chat replay pages so messages up to two minutes ahead of `time` are ready. */
  async ensureChat(time: number) {
    if (!this.settings.chatReplay || this.chatLoading || this.abort.signal.aborted) return
    if (!this.chatNextToken && !this.chatSeekToken) return
    if (this.chatLoadedUntil >= time + CHAT_LOOKAHEAD_SECONDS) return
    this.chatLoading = true
    try {
      const seeking = time > this.chatLoadedUntil + CHAT_SEEK_JUMP_SECONDS && this.chatSeekToken
      const token = seeking ? this.chatSeekToken : this.chatNextToken
      if (!token) return
      const json = await this.client.post(
        "live_chat/get_live_chat_replay",
        { continuation: token, currentPlayerState: { playerOffsetMs: String(Math.floor((seeking ? time : this.chatLoadedUntil) * 1000)) } },
        this.abort.signal,
      )
      const page = parseChatReplayPage(json)
      for (const message of page.messages) this.chatMessages.set(message.id, message)
      const lastTime = page.messages.at(-1)?.time
      this.chatNextToken = page.nextToken
      this.chatSeekToken = page.seekToken ?? this.chatSeekToken
      this.chatLoadedUntil = lastTime !== undefined ? Math.max(lastTime, seeking ? time : this.chatLoadedUntil) : Infinity
      this.update({ counts: { ...this.status.counts, chat: cuesFromChat([...this.chatMessages.values()]).length } })
    } catch {
      this.chatNextToken = undefined
    } finally {
      this.chatLoading = false
    }
  }
}

function countCues(cues: Cue[]) {
  return {
    timestamp: cues.filter((c) => c.source === "timestamp").length,
    matched: cues.filter((c) => c.source === "on-device" || c.source === "keywords").length,
  }
}
