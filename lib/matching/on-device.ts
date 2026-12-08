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

/** Whether Chrome's on-device model can run here: "available", "downloadable", "downloading", "unavailable" or "missing". */
export async function onDeviceStatus(): Promise<OnDeviceStatus> {
  const model = getLanguageModel()
  if (!model) return "missing"
  try {
    // Some Chromium builds expose the API but never answer; treat a slow reply as unavailable.
    const timeout = new Promise<OnDeviceStatus>((resolve) => setTimeout(() => resolve("unavailable"), 3000))
    return await Promise.race([model.availability(LANGUAGE_OPTIONS), timeout])
  } catch {
    return "unavailable"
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
const BATCH_SIZE = 6

function sectionLine(window: TranscriptWindow) {
  const text = window.text.length > SECTION_CHARS ? `${window.text.slice(0, SECTION_CHARS)}…` : window.text
  return `[${window.id}] ${formatClock(window.start)} ${text}`
}

function estimateTokens(text: string) {
  return Math.ceil(text.length / 3.5)
}

/** Sections to show the model: the whole transcript if it fits, otherwise the best keyword candidates per comment. */
function sectionsFor(index: KeywordIndex, batch: VideoComment[], budgetTokens: number) {
  const all = index.windows
  if (estimateTokens(all.map(sectionLine).join("\n")) <= budgetTokens) return all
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

export interface OnDeviceOptions {
  index: KeywordIndex
  comments: VideoComment[]
  signal: AbortSignal
  onMatches: (matches: CommentMatch[], done: number, total: number) => void
}

/**
 * Places comments with Gemini Nano. Each batch of comments goes to a fresh
 * clone of a session that holds the instructions, so earlier batches don't
 * eat into the context window.
 */
export async function matchOnDevice({ index, comments, signal, onMatches }: OnDeviceOptions) {
  const model = getLanguageModel()
  if (!model) throw new Error("Chrome's built-in AI isn't available on this page.")
  const base = await model.create({
    ...LANGUAGE_OPTIONS,
    initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
    signal,
  })
  try {
    const window = base.contextWindow ?? base.inputQuota ?? 4096
    const used = base.contextUsage ?? base.inputUsage ?? 300
    const budget = Math.max(800, Math.floor((window - used) * 0.6) - 400)
    const results: CommentMatch[] = []
    for (let start = 0; start < comments.length; start += BATCH_SIZE) {
      signal.throwIfAborted()
      const batch = comments.slice(start, start + BATCH_SIZE)
      const sections = sectionsFor(index, batch, budget)
      if (sections.length === 0) continue
      const prompt = [
        "Transcript sections:",
        ...sections.map(sectionLine),
        "",
        "Comments:",
        ...batch.map((c, i) => `(${i + 1}) ${c.text.replace(/\s+/g, " ").slice(0, 300)}`),
        "",
        `Return {"matches": [{"comment": <comment number>, "section": <section id or -1>}]} with one entry per comment.`,
      ].join("\n")
      const session = await base.clone({ signal })
      let raw: string
      try {
        raw = await session.prompt(prompt, { responseConstraint: RESPONSE_CONSTRAINT, signal })
      } finally {
        session.destroy()
      }
      const parsed = responseSchema.safeParse(safeJson(raw))
      const batchMatches: CommentMatch[] = []
      if (parsed.success) {
        const allowed = new Map(sections.map((s) => [s.id, s]))
        for (const { comment: number, section } of parsed.data.matches) {
          const comment = batch[number - 1]
          const target = allowed.get(section)
          if (!comment || !target) continue
          batchMatches.push({ comment, time: pickTimeInWindow(target, comment.text), method: "on-device" })
        }
      }
      results.push(...batchMatches)
      onMatches(batchMatches, Math.min(start + BATCH_SIZE, comments.length), comments.length)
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
