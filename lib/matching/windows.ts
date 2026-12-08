import type { TranscriptSegment } from "../youtube/transcript"

export interface TranscriptWindow {
  id: number
  start: number
  end: number
  text: string
  segments: TranscriptSegment[]
}

/** Groups transcript segments into windows of roughly `seconds` each. */
export function buildWindows(segments: TranscriptSegment[], seconds = 30): TranscriptWindow[] {
  const windows: TranscriptWindow[] = []
  let current: TranscriptSegment[] = []
  let windowStart = 0
  const flush = (end: number) => {
    if (current.length === 0) return
    windows.push({
      id: windows.length,
      start: windowStart,
      end,
      text: current.map((s) => s.text).join(" "),
      segments: current,
    })
    current = []
  }
  for (const segment of segments) {
    if (current.length > 0 && segment.start - windowStart >= seconds) flush(segment.start)
    if (current.length === 0) windowStart = segment.start
    current.push(segment)
  }
  const last = segments.at(-1)
  flush(last ? last.start + 5 : 0)
  return windows
}
