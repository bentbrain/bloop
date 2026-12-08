import { z } from "zod"
import { findValues } from "./walk"

const continuationTokenSchema = z.object({
  continuationEndpoint: z.object({
    continuationCommand: z.object({ token: z.string() }),
  }),
})

const commentSectionSchema = z.object({
  sectionIdentifier: z.literal("comment-item-section"),
  contents: z.array(z.object({ continuationItemRenderer: continuationTokenSchema.optional() })),
})

const transcriptCommandSchema = z.object({
  contentSourcePanelIdentifier: z.object({ tag: z.literal("PAmodern_transcript_view") }),
  globalConfiguration: z.object({ params: z.string() }),
})

const liveChatSchema = z.object({
  isReplay: z.boolean().optional(),
  continuations: z
    .array(z.object({ reloadContinuationData: z.object({ continuation: z.string() }).optional() }))
    .optional(),
})

export interface WatchData {
  commentsToken?: string
  transcriptParams?: string
  chatReplayToken?: string
}

/** Pulls the continuation tokens this extension needs out of a `/next` (watch page) response. */
export function parseWatchNext(json: unknown): WatchData {
  const data: WatchData = {}

  for (const value of findValues(json, "itemSectionRenderer")) {
    const section = commentSectionSchema.safeParse(value)
    if (!section.success) continue
    const token = section.data.contents.find((item) => item.continuationItemRenderer)?.continuationItemRenderer
    if (token) data.commentsToken = token.continuationEndpoint.continuationCommand.token
    break
  }

  for (const value of findValues(json, "updateEngagementPanelContentCommand")) {
    const command = transcriptCommandSchema.safeParse(value)
    if (command.success) {
      data.transcriptParams = command.data.globalConfiguration.params
      break
    }
  }

  for (const value of findValues(json, "liveChatRenderer")) {
    const chat = liveChatSchema.safeParse(value)
    if (!chat.success || chat.data.isReplay !== true) continue
    data.chatReplayToken = chat.data.continuations?.find((c) => c.reloadContinuationData)?.reloadContinuationData?.continuation
    break
  }

  return data
}
