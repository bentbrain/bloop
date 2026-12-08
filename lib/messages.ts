import { z } from "zod"

export const phases = ["idle", "loading", "matching", "ready", "error"] as const

export const statusSchema = z.object({
  videoId: z.string().nullable(),
  phase: z.enum(phases),
  counts: z.object({ timestamp: z.number(), matched: z.number(), chat: z.number(), scanned: z.number() }),
  matcher: z.enum(["off", "keywords", "on-device"]).nullable(),
  onDevice: z.enum(["available", "downloadable", "downloading", "unavailable", "missing", "timeout", "error"]).nullable(),
  progress: z.object({ done: z.number(), total: z.number() }).nullable(),
  note: z.string().nullable(),
})

export type VideoStatus = z.infer<typeof statusSchema>

export const STATUS_REQUEST = "bloop:status"

export const statusRequestSchema = z.object({ type: z.literal(STATUS_REQUEST) })

export const idleStatus: VideoStatus = {
  videoId: null,
  phase: "idle",
  counts: { timestamp: 0, matched: 0, chat: 0, scanned: 0 },
  matcher: null,
  onDevice: null,
  progress: null,
  note: null,
}
