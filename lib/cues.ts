import type { Density, Settings } from "./settings"
import { clipText, hashString } from "./utils"
import type { CommentMatch } from "./matching/types"
import type { ChatMessage } from "./youtube/chat"
import { timedSnippets, type CommentEmoji, type VideoComment } from "./youtube/comments"

export type CueSource = "timestamp" | "on-device" | "keywords" | "chat"

export interface Cue {
  id: string
  time: number
  text: string
  author: string
  likes: number
  source: CueSource
  paid?: string
  /** The YouTube comment this cue came from. Chat cues have none. */
  commentId?: string
  /** Images for the YouTube emoji placeholders in `text`. */
  emojis?: Record<string, CommentEmoji>
}

export interface ScheduledCue extends Cue {
  start: number
  end: number
  /** Index into the overlay's bubble positions. */
  slot: number
  /** Index into the bubble colours. */
  tone: number
}

export const SLOT_COUNT = 6
export const TONE_COUNT = 5
const MAX_TEXT = 150

/** The comment's emoji that appear in `text`, or nothing when none do. */
function emojisIn(text: string, emojis: VideoComment["emojis"]) {
  if (!emojis) return {}
  const used = Object.entries(emojis).filter(([char]) => text.includes(char))
  return used.length > 0 ? { emojis: Object.fromEntries(used) } : {}
}

export function cuesFromComments(comments: VideoComment[]): Cue[] {
  const cues: Cue[] = []
  for (const comment of comments) {
    timedSnippets(comment).forEach((snippet, i) => {
      const text = clipText(snippet.text, MAX_TEXT)
      cues.push({
        id: `${comment.id}#${i}`,
        time: snippet.seconds,
        text,
        author: comment.author,
        likes: comment.likes,
        source: "timestamp",
        commentId: comment.id,
        ...emojisIn(text, comment.emojis),
      })
    })
  }
  return cues
}

export function cuesFromMatches(matches: CommentMatch[]): Cue[] {
  return matches.map(({ comment, time, method }) => {
    const text = clipText(comment.text, MAX_TEXT)
    return {
      id: comment.id,
      time,
      text,
      author: comment.author,
      likes: comment.likes,
      source: method,
      commentId: comment.id,
      ...emojisIn(text, comment.emojis),
    }
  })
}

const CHAT_BUCKET_SECONDS = 20

function chatScore(message: ChatMessage) {
  if (message.paid) return 100
  const text = message.text
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  if (letters < 8 || /https?:\/\//i.test(text)) return 0
  if (text.length > 160) return 1
  // Prefer full sentences over spam: medium length, some variety in characters.
  const variety = new Set(text.toLowerCase()).size
  return Math.min(text.length, 90) / 10 + variety / 4
}

/** Picks at most one chat message per 20-second stretch, preferring Super Chats and real sentences. */
export function cuesFromChat(messages: ChatMessage[]): Cue[] {
  const buckets = new Map<number, ChatMessage>()
  for (const message of messages) {
    const score = chatScore(message)
    if (score <= 0) continue
    const bucket = Math.floor(message.time / CHAT_BUCKET_SECONDS)
    const current = buckets.get(bucket)
    if (!current || score > chatScore(current)) buckets.set(bucket, message)
  }
  return [...buckets.values()].map((message) => ({
    id: `chat:${message.id}`,
    // Chat reacts a few seconds after the moment it's about.
    time: Math.max(0, message.time - 3),
    text: clipText(message.text, MAX_TEXT),
    author: message.author,
    likes: 0,
    source: "chat",
    paid: message.paid,
  }))
}

const DENSITY: Record<Density, { maxVisible: number; minGap: number }> = {
  chill: { maxVisible: 1, minGap: 14 },
  normal: { maxVisible: 2, minGap: 6 },
  chaos: { maxVisible: 3, minGap: 2 },
}

function priority(cue: Cue) {
  const likes = Math.log10(cue.likes + 1)
  switch (cue.source) {
    case "timestamp":
      return 3 + likes
    case "on-device":
      return 2 + likes * 0.8
    case "keywords":
      return 1.5 + likes * 0.6
    case "chat":
      return cue.paid ? 3 : 1
  }
}

function duration(cue: Cue, base: number) {
  const words = cue.text.split(/\s+/).length
  return Math.min(base * 1.5, Math.max(base * 0.7, base + (words - 12) * 0.2))
}

/**
 * Chooses which cues to show and when. Higher priority cues claim time first;
 * a cue may slide up to 3 seconds later to find room. Each accepted cue gets a
 * free position on screen and a colour.
 */
export function scheduleCues(cues: Cue[], settings: Pick<Settings, "density" | "bubbleSeconds">): ScheduledCue[] {
  const { maxVisible, minGap } = DENSITY[settings.density]
  const seen = new Set<string>()
  const ordered = [...cues]
    .sort((a, b) => priority(b) - priority(a) || a.time - b.time)
    .filter((cue) => {
      const key = `${Math.round(cue.time)}:${cue.text.toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })

  const accepted: ScheduledCue[] = []
  for (const cue of ordered) {
    const length = duration(cue, settings.bubbleSeconds)
    for (const shift of [0, 1.5, 3]) {
      const start = cue.time + shift
      const end = start + length
      if (peakOverlap(accepted, start, end) >= maxVisible) continue
      if (accepted.some((a) => Math.abs(a.start - start) < minGap)) continue
      const hash = hashString(cue.id)
      accepted.push({ ...cue, start, end, slot: -1, tone: hash % TONE_COUNT })
      break
    }
  }

  accepted.sort((a, b) => a.start - b.start)
  for (const cue of accepted) {
    const neighbours = accepted.filter((a) => a !== cue && a.slot >= 0 && a.start < cue.end && cue.start < a.end)
    cue.slot = firstFree(hashString(cue.id) % SLOT_COUNT, SLOT_COUNT, new Set(neighbours.map((a) => a.slot)))
    cue.tone = firstFree(cue.tone, TONE_COUNT, new Set(neighbours.map((a) => a.tone)))
  }
  return accepted
}

/** The first value from `start` upward (wrapping at `count`) that isn't taken, or `start` if all are. */
function firstFree(start: number, count: number, taken: Set<number>) {
  for (let i = 0; i < count; i++) {
    const value = (start + i) % count
    if (!taken.has(value)) return value
  }
  return start
}

/** The most intervals that are on screen at the same instant anywhere in [start, end). */
function peakOverlap(intervals: { start: number; end: number }[], start: number, end: number) {
  const overlapping = intervals.filter((a) => a.start < end && start < a.end)
  let peak = 0
  for (const point of [start, ...overlapping.map((a) => a.start).filter((t) => t > start)]) {
    const active = overlapping.filter((a) => a.start <= point && point < a.end).length
    peak = Math.max(peak, active)
  }
  return peak
}
