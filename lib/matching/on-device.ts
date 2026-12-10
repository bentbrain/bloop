import { z } from "zod"
import { formatClock } from "../utils"
import type { VideoComment } from "../youtube/comments"
import { pickTimeInWindow, rankWindows, type KeywordIndex } from "./keywords"
import type { CommentMatch } from "./types"
import type { TranscriptWindow } from "./windows"

export type OnDeviceStatus = LanguageModelAvailability | "missing"

const LANGUAGE_OPTIONS = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
}

function getLanguageModel() {
  return typeof LanguageModel === "undefined" ? undefined : LanguageModel
}

export type OnDeviceCheck = OnDeviceStatus | "timeout" | "error"

/**
 * Whether Chrome's on-device model can run in this context: "available",
 * "downloadable", "downloading", "unavailable" or "missing" (no Prompt API).
 * "timeout" means the browser didn't answer within `timeoutMs`; some
 * Chromium builds expose the API but never answer, and a first call from a
 * web page can take several seconds while Chrome starts the model service.
 */
export async function onDeviceStatus(timeoutMs = 3000): Promise<OnDeviceCheck> {
  const model = getLanguageModel()
  if (!model) return "missing"
  try {
    const timeout = new Promise<OnDeviceCheck>((resolve) => setTimeout(() => resolve("timeout"), timeoutMs))
    return await Promise.race([model.availability(LANGUAGE_OPTIONS), timeout])
  } catch {
    return "error"
  }
}

/** Starts (or finishes) the Gemini Nano download. Call from a click handler. */
export async function downloadOnDeviceModel(onProgress: (fraction: number) => void) {
  const model = getLanguageModel()
  if (!model) throw new Error("This browser doesn't have Chrome's built-in AI.")
  const session = await model.create({
    ...LANGUAGE_OPTIONS,
    monitor(monitor) {
      monitor.addEventListener("downloadprogress", (event) => onProgress(event.loaded))
    },
  })
  session.destroy()
}

const SYSTEM_PROMPT = `You place YouTube comments on a video's timeline.
You get transcript sections, each with an id and a start time, and a numbered list of comments.
For each comment, pick the id of the section the comment quotes, describes or reacts to.
Use -1 when the comment is about the whole video, the creator, other viewers, or when no section clearly fits.
Pick a section only when the comment refers to something specific that is said or happens in it.`

const responseSchema = z.object({
  matches: z.array(z.object({ comment: z.number().int(), section: z.number().int() })),
})

const RESPONSE_CONSTRAINT = {
  type: "object",
  properties: {
    matches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          comment: { type: "integer" },
          section: { type: "integer" },
        },
        required: ["comment", "section"],
      },
    },
  },
  required: ["matches"],
}

const SECTION_CHARS = 260
/** Comments per prompt when the transcript sits in the session and each prompt carries only comments. */
const FULL_TRANSCRIPT_BATCH = 15
/** Comments per prompt when each prompt carries its own shortlist of transcript sections. */
const SHORTLIST_BATCH = 8
/** Room left in the context window for one batch of comments and the model's answer. */
const BATCH_RESERVE_TOKENS = 2200

function sectionLine(window: TranscriptWindow) {
  const text = window.text.length > SECTION_CHARS ? `${window.text.slice(0, SECTION_CHARS)}…` : window.text
  return `[${window.id}] ${formatClock(window.start)} ${text}`
}

function estimateTokens(text: string) {
  return Math.ceil(text.length / 3.5)
}

/** For transcripts too long to hold in the session: the best keyword candidates for each comment in a batch. */
function shortlistFor(index: KeywordIndex, batch: VideoComment[], budgetTokens: number) {
  const chosen = new Map<number, TranscriptWindow>()
  for (let rank = 0; rank < 4; rank++) {
    for (const comment of batch) {
      const candidate = rankWindows(index, comment.text)[rank]?.window
      if (candidate) chosen.set(candidate.id, candidate)
    }
    const used = estimateTokens([...chosen.values()].map(sectionLine).join("\n"))
    if (used > budgetTokens) break
  }
  return [...chosen.values()].sort((a, b) => a.start - b.start)
}

function commentLines(batch: VideoComment[]) {
  return batch.map((c, i) => `(${i + 1}) ${c.text.replace(/[\ue000-\uf8ff]/g, "").replace(/\s+/g, " ").slice(0, 300)}`)
}

const ANSWER_FORMAT = `Return {"matches": [{"comment": <comment number>, "section": <section id or -1>}]} with one entry per comment.`

export interface OnDeviceBatch {
  /** Every comment in the batch, matched or not. */
  checked: VideoComment[]
  matches: CommentMatch[]
}

export interface OnDeviceOptions {
  index: KeywordIndex
  comments: VideoComment[]
  signal: AbortSignal
  onBatch: (batch: OnDeviceBatch, done: number, total: number) => void
}

/**
 * Places comments with Gemini Nano.
 *
 * When the transcript fits, it goes into the session's system prompt once and
 * every batch runs on a clone of that session, so each prompt carries only
 * comments. Longer transcripts fall back to sending each batch with a keyword
 * shortlist of sections.
 */
export async function matchOnDevice({ index, comments, signal, onBatch }: OnDeviceOptions) {
  const model = getLanguageModel()
  if (!model) throw new Error("Chrome's built-in AI isn't available on this page.")

  const probe = await model.create({
    ...LANGUAGE_OPTIONS,
    initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
    signal,
  })
  const contextWindow = probe.contextWindow ?? probe.inputQuota ?? 4096
  const systemTokens = probe.contextUsage ?? probe.inputUsage ?? 300
  const transcript = index.windows.map(sectionLine).join("\n")
  const fullTranscript = estimateTokens(transcript) <= contextWindow - systemTokens - BATCH_RESERVE_TOKENS

  let base = probe
  if (fullTranscript) {
    probe.destroy()
    base = await model.create({
      ...LANGUAGE_OPTIONS,
      initialPrompts: [{ role: "system", content: `${SYSTEM_PROMPT}\n\nTranscript sections:\n${transcript}` }],
      signal,
    })
  }

  try {
    const batchSize = fullTranscript ? FULL_TRANSCRIPT_BATCH : SHORTLIST_BATCH
    const shortlistBudget = Math.max(800, Math.floor((contextWindow - systemTokens) * 0.6) - 400)
    const results: CommentMatch[] = []
    for (let start = 0; start < comments.length; start += batchSize) {
      signal.throwIfAborted()
      const batch = comments.slice(start, start + batchSize)
      const sections = fullTranscript ? index.windows : shortlistFor(index, batch, shortlistBudget)
      const prompt = fullTranscript
        ? ["Comments:", ...commentLines(batch), "", ANSWER_FORMAT].join("\n")
        : ["Transcript sections:", ...sections.map(sectionLine), "", "Comments:", ...commentLines(batch), "", ANSWER_FORMAT].join("\n")

      const session = await base.clone({ signal })
      let raw: string
      try {
        raw = await session.prompt(prompt, { responseConstraint: RESPONSE_CONSTRAINT, signal })
      } finally {
        session.destroy()
      }

      const matches: CommentMatch[] = []
      const parsed = responseSchema.safeParse(safeJson(raw))
      if (parsed.success) {
        const allowed = new Map(sections.map((s) => [s.id, s]))
        for (const { comment: number, section } of parsed.data.matches) {
          const comment = batch[number - 1]
          const target = allowed.get(section)
          if (!comment || !target || matches.some((m) => m.comment === comment)) continue
          matches.push({ comment, time: pickTimeInWindow(target, comment.text), method: "on-device" })
        }
      }
      results.push(...matches)
      onBatch({ checked: batch, matches }, Math.min(start + batchSize, comments.length), comments.length)
    }
    return results
  } finally {
    base.destroy()
  }
}

function safeJson(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed
  } catch {
    return null
  }
}
