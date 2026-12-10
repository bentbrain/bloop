import { z } from "zod"
import { findValues, isRecord } from "./walk"

export interface CommentTimestamp {
  /** Seconds into the video. */
  seconds: number
  /** UTF-16 offset of the timestamp link inside the comment text. */
  index: number
  length: number
}

/** A YouTube emoji, such as :face-purple-crying:, drawn as an image. */
export interface CommentEmoji {
  url: string
  label: string
}

export interface VideoComment {
  id: string
  /** The comment text. Each YouTube emoji is one Private Use Area character, a key of `emojis`. */
  text: string
  author: string
  likes: number
  timestamps: CommentTimestamp[]
  emojis?: Record<string, CommentEmoji>
}

const commandRunSchema = z.object({
  startIndex: z.number(),
  length: z.number(),
  onTap: z
    .object({
      innertubeCommand: z
        .object({
          watchEndpoint: z
            .object({ videoId: z.string().optional(), startTimeSeconds: z.number().optional() })
            .optional(),
        })
        .optional(),
    })
    .optional(),
})

const attachmentRunSchema = z.object({
  startIndex: z.number(),
  length: z.number(),
  element: z.object({
    type: z.object({
      imageType: z.object({
        image: z.object({ sources: z.array(z.object({ url: z.string(), width: z.number().optional() })) }),
      }),
    }),
    properties: z
      .object({ accessibilityProperties: z.object({ label: z.string().optional() }).optional() })
      .optional(),
  }),
})

const commentEntitySchema = z.object({
  properties: z.object({
    commentId: z.string(),
    replyLevel: z.number().optional(),
    content: z.object({
      content: z.string(),
      commandRuns: z.array(commandRunSchema).optional(),
      attachmentRuns: z.array(z.unknown()).optional(),
    }),
  }),
  author: z.object({ displayName: z.string() }).optional(),
  toolbar: z.object({ likeCountNotliked: z.string().optional() }).optional(),
})

const continuationItemsSchema = z.object({
  continuationItems: z.array(z.unknown()).optional(),
})

const nextTokenSchema = z.object({
  continuationItemRenderer: z.object({
    continuationEndpoint: z
      .object({ continuationCommand: z.object({ token: z.string() }) })
      .optional(),
    button: z
      .object({
        buttonRenderer: z.object({
          command: z.object({ continuationCommand: z.object({ token: z.string() }) }),
        }),
      })
      .optional(),
  }),
})

/** Turns YouTube's abbreviated like counts ("572K", "1.2M", "38") into numbers. */
export function parseCount(text: string | undefined) {
  if (!text) return 0
  const match = text.replace(/,/g, "").match(/^([\d.]+)\s*([KMB])?/i)
  if (!match?.[1]) return 0
  const value = Number(match[1])
  const unit = match[2]?.toUpperCase()
  const scale = unit === "K" ? 1e3 : unit === "M" ? 1e6 : unit === "B" ? 1e9 : 1
  return Math.round(value * scale)
}

function findNextToken(json: unknown) {
  if (!isRecord(json)) return undefined
  const endpoints = json.onResponseReceivedEndpoints
  if (!Array.isArray(endpoints)) return undefined
  let token: string | undefined
  for (const endpoint of endpoints) {
    if (!isRecord(endpoint)) continue
    const action = endpoint.reloadContinuationItemsCommand ?? endpoint.appendContinuationItemsAction
    const parsed = continuationItemsSchema.safeParse(action)
    const last = parsed.success ? parsed.data.continuationItems?.at(-1) : undefined
    const next = nextTokenSchema.safeParse(last)
    if (!next.success) continue
    const renderer = next.data.continuationItemRenderer
    token =
      renderer.continuationEndpoint?.continuationCommand.token ??
      renderer.button?.buttonRenderer.command.continuationCommand.token ??
      token
  }
  return token
}

/** First character of the Unicode Private Use Area, which stands in for YouTube emoji in comment text. */
const EMOJI_BASE = 0xe000

/**
 * Replaces YouTube's own emoji, which arrive as shortcodes like ":face-purple-crying:"
 * with an image attached, by one placeholder character each. Unicode emoji such as 😂
 * also carry an image, but already render as text, so they stay. Returns the new text
 * and a function that moves an offset in the old text to the new one.
 */
function replaceEmoji(text: string, runs: unknown[]) {
  const emojis: Record<string, CommentEmoji> = {}
  const byShortcode = new Map<string, string>()
  const replaced: { index: number; length: number; char: string }[] = []
  for (const value of runs) {
    const run = attachmentRunSchema.safeParse(value)
    if (!run.success) continue
    const { startIndex, length, element } = run.data
    const shortcode = text.slice(startIndex, startIndex + length)
    if (shortcode.length < 3 || /\p{Extended_Pictographic}/u.test(shortcode)) continue
    const source = element.type.imageType.image.sources.reduce((best, s) => ((s.width ?? 0) > (best.width ?? 0) ? s : best))
    let char = byShortcode.get(shortcode)
    if (!char) {
      char = String.fromCharCode(EMOJI_BASE + byShortcode.size)
      byShortcode.set(shortcode, char)
      const label = element.properties?.accessibilityProperties?.label ?? shortcode
      emojis[char] = { url: source.url, label }
    }
    replaced.push({ index: startIndex, length, char })
  }
  if (replaced.length === 0) return { text, emojis: undefined, shift: (index: number) => index }
  replaced.sort((a, b) => a.index - b.index)
  let out = ""
  let cursor = 0
  for (const run of replaced) {
    if (run.index < cursor) continue
    out += text.slice(cursor, run.index) + run.char
    cursor = run.index + run.length
  }
  out += text.slice(cursor)
  const shift = (index: number) =>
    index - replaced.filter((run) => run.index + run.length <= index).reduce((sum, run) => sum + run.length - 1, 0)
  return { text: out, emojis, shift }
}

/** Parses one page of top-level comments from a `/next` continuation response. */
export function parseCommentsPage(json: unknown, videoId: string) {
  const comments: VideoComment[] = []
  for (const value of findValues(json, "commentEntityPayload")) {
    const parsed = commentEntitySchema.safeParse(value)
    if (!parsed.success) continue
    const { properties, author, toolbar } = parsed.data
    if ((properties.replyLevel ?? 0) > 0) continue
    const { text, emojis, shift } = replaceEmoji(properties.content.content, properties.content.attachmentRuns ?? [])
    const timestamps: CommentTimestamp[] = []
    for (const run of properties.content.commandRuns ?? []) {
      const endpoint = run.onTap?.innertubeCommand?.watchEndpoint
      if (endpoint?.startTimeSeconds === undefined) continue
      if (endpoint.videoId && endpoint.videoId !== videoId) continue
      timestamps.push({ seconds: endpoint.startTimeSeconds, index: shift(run.startIndex), length: run.length })
    }
    comments.push({
      id: properties.commentId,
      text,
      author: author?.displayName ?? "",
      likes: parseCount(toolbar?.likeCountNotliked),
      timestamps,
      ...(emojis ? { emojis } : {}),
    })
  }
  return { comments, nextToken: findNextToken(json) }
}

/**
 * Splits a comment into the text that belongs to each of its timestamps.
 * "2:34 the dog" gives one snippet at 154s. A list such as
 * "0:10 intro\n1:20 the drop" gives one snippet per line.
 */
export function timedSnippets(comment: VideoComment) {
  const { text, timestamps } = comment
  const sorted = [...timestamps].sort((a, b) => a.index - b.index)
  const snippets: { seconds: number; text: string }[] = []
  sorted.forEach((stamp, i) => {
    const lineStart = text.lastIndexOf("\n", stamp.index - 1) + 1
    const nextBreak = text.indexOf("\n", stamp.index + stamp.length)
    const lineEnd = nextBreak < 0 ? text.length : nextBreak
    const nextStamp = sorted[i + 1]
    const end = nextStamp && nextStamp.index < lineEnd ? nextStamp.index : lineEnd
    let snippet = tidy(joinAround(text.slice(lineStart, stamp.index), text.slice(stamp.index + stamp.length, end)))
    if (sorted.length === 1 && snippet.length < 4) {
      // A lone timestamp on its own line: use the whole comment as the caption.
      snippet = tidy(joinAround(text.slice(0, stamp.index), text.slice(stamp.index + stamp.length)))
    }
    if (snippet.length >= 2) snippets.push({ seconds: stamp.seconds, text: snippet })
  })
  return snippets
}

/**
 * Joins the text on either side of a removed timestamp, so
 * "small typo: at time 14:55, the label is wrong" reads "small typo: the label is wrong".
 */
function joinAround(before: string, after: string) {
  const left = before.replace(/\s*\b(at time|at|around|from|time|timestamp)\s*$/i, "").replace(/[\s\-–—(@]+$/, "")
  const startsClause = /^\s*[,;]/.test(after)
  const right = after.replace(/^[\s,.;:)\-–—]+/, "")
  if (!left || !right) return `${left}${right}`
  const separator = startsClause && !/[.:!?,;]$/.test(left) ? ", " : " "
  return `${left}${separator}${right}`
}

function tidy(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|>,.)\]]+/, "")
    .replace(/[\s\-–—:|<,([]+$/, "")
    .replace(/^(at|@)\s+/i, "")
    .trim()
}
