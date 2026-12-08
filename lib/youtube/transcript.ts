import { z } from "zod"
import { parseClock } from "../utils"
import { findValues } from "./walk"

export interface TranscriptSegment {
  start: number
  text: string
}

const segmentSchema = z.object({
  simpleText: z.string(),
  timestamp: z.string(),
})

/**
 * Builds the `get_panel` params YouTube's transcript panel sends: protobuf
 * field 149 wrapping { 1: videoId, 3: 1 }, base64 encoded. Used when the
 * watch response doesn't include the params.
 */
export function buildTranscriptParams(videoId: string) {
  const id = Array.from(new TextEncoder().encode(videoId))
  const inner = [0x0a, id.length, ...id, 0x18, 0x01]
  const bytes = [0xaa, 0x09, inner.length, ...inner]
  return btoa(String.fromCharCode(...bytes))
}

/** Parses transcript segments from a `get_panel` response for the transcript view. */
export function parseTranscript(json: unknown): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  for (const value of findValues(json, "transcriptSegmentViewModel")) {
    const parsed = segmentSchema.safeParse(value)
    if (!parsed.success) continue
    const start = parseClock(parsed.data.timestamp)
    const text = parsed.data.simpleText.replace(/\s+/g, " ").trim()
    if (start === null || !text) continue
    segments.push({ start, text })
  }
  return segments.sort((a, b) => a.start - b.start)
}
