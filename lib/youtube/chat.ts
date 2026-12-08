import { z } from "zod"
import { findValues, isRecord } from "./walk"

export interface ChatMessage {
  id: string
  /** Seconds into the video. */
  time: number
  text: string
  author: string
  /** Super Chat amount, such as "$5.00". */
  paid?: string
}

const runSchema = z.object({
  text: z.string().optional(),
  emoji: z
    .object({
      emojiId: z.string().optional(),
      isCustomEmoji: z.boolean().optional(),
      shortcuts: z.array(z.string()).optional(),
    })
    .optional(),
})

const messageRendererSchema = z.object({
  id: z.string(),
  message: z.object({ runs: z.array(runSchema) }).optional(),
  authorName: z.object({ simpleText: z.string() }).optional(),
  purchaseAmountText: z.object({ simpleText: z.string() }).optional(),
})

const replayActionSchema = z.object({
  videoOffsetTimeMsec: z.string(),
  actions: z.array(z.unknown()),
})

const continuationsSchema = z.array(
  z.object({
    liveChatReplayContinuationData: z.object({ continuation: z.string() }).optional(),
    playerSeekContinuationData: z.object({ continuation: z.string() }).optional(),
  }),
)

function runsToText(runs: z.infer<typeof runSchema>[]) {
  return runs
    .map((run) => {
      if (run.text !== undefined) return run.text
      if (run.emoji && !run.emoji.isCustomEmoji) return run.emoji.emojiId ?? ""
      return ""
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim()
}

/** Parses one page of live chat replay from `live_chat/get_live_chat_replay`. */
export function parseChatReplayPage(json: unknown) {
  const messages: ChatMessage[] = []
  for (const value of findValues(json, "replayChatItemAction")) {
    const replay = replayActionSchema.safeParse(value)
    if (!replay.success) continue
    const time = Number(replay.data.videoOffsetTimeMsec) / 1000
    for (const action of replay.data.actions) {
      if (!isRecord(action) || !isRecord(action.addChatItemAction)) continue
      const item = action.addChatItemAction.item
      if (!isRecord(item)) continue
      const renderer = item.liveChatTextMessageRenderer ?? item.liveChatPaidMessageRenderer
      const parsed = messageRendererSchema.safeParse(renderer)
      if (!parsed.success) continue
      const text = runsToText(parsed.data.message?.runs ?? [])
      if (!text) continue
      messages.push({
        id: parsed.data.id,
        time,
        text,
        author: parsed.data.authorName?.simpleText ?? "",
        paid: parsed.data.purchaseAmountText?.simpleText,
      })
    }
  }

  let nextToken: string | undefined
  let seekToken: string | undefined
  for (const value of findValues(json, "liveChatContinuation")) {
    if (!isRecord(value)) continue
    const continuations = continuationsSchema.safeParse(value.continuations)
    if (!continuations.success) continue
    for (const c of continuations.data) {
      nextToken ??= c.liveChatReplayContinuationData?.continuation
      seekToken ??= c.playerSeekContinuationData?.continuation
    }
  }
  return { messages, nextToken, seekToken }
}
