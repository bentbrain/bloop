import { describe, expect, it } from "vitest"
import { scheduleCues, type Cue } from "@/lib/cues"
import { buildKeywordIndex, matchByKeywords } from "@/lib/matching/keywords"
import { buildWindows } from "@/lib/matching/windows"
import type { VideoComment } from "@/lib/youtube/comments"

const transcript = [
  { start: 0, text: "Welcome back to the workshop. Today we're restoring an old wooden canoe." },
  { start: 12, text: "First we strip the varnish with a heat gun and a scraper." },
  { start: 40, text: "The hull has a crack near the stern, so we glue in a cedar patch." },
  { start: 75, text: "Now the fiberglass cloth goes on, followed by three coats of epoxy." },
  { start: 110, text: "Finally the canoe goes back in the lake for a test paddle." },
]

function comment(id: string, text: string): VideoComment {
  return { id, text, author: "@a", likes: 1, timestamps: [] }
}

describe("keyword matching", () => {
  const index = buildKeywordIndex(buildWindows(transcript, 30))

  it("places a comment that names something specific", () => {
    const [match] = matchByKeywords(index, [comment("1", "That cedar patch on the stern crack was so clean")])
    expect(match?.time).toBe(40)
    expect(match?.method).toBe("keywords")
  })

  it("skips comments about the whole video", () => {
    expect(matchByKeywords(index, [comment("2", "Love this channel, great work as always")])).toEqual([])
  })
})

describe("scheduleCues", () => {
  const cue = (id: string, time: number, likes = 0): Cue => ({
    id,
    time,
    text: "short text here",
    author: "@a",
    likes,
    source: "timestamp",
  })

  it("keeps no more bubbles on screen than the density allows", () => {
    const cues = Array.from({ length: 12 }, (_, i) => cue(`c${i}`, 10 + i * 0.5, i))
    for (const density of ["chill", "normal", "chaos"] as const) {
      const scheduled = scheduleCues(cues, { density, bubbleSeconds: 7 })
      const max = { chill: 1, normal: 2, chaos: 3 }[density]
      for (const a of scheduled) {
        const onScreen = scheduled.filter((b) => b.start <= a.start && a.start < b.end)
        expect(onScreen.length).toBeLessThanOrEqual(max)
        expect(new Set(onScreen.map((b) => b.slot)).size).toBe(onScreen.length)
        expect(new Set(onScreen.map((b) => b.tone)).size).toBe(onScreen.length)
      }
    }
  })

  it("prefers the most liked comment when two compete for a moment", () => {
    const low = { ...cue("low", 30, 2), text: "a quieter take" }
    const scheduled = scheduleCues([low, cue("high", 30, 5000)], { density: "chill", bubbleSeconds: 7 })
    expect(scheduled[0]?.id).toBe("high")
  })

  it("drops exact duplicates", () => {
    const scheduled = scheduleCues([cue("a", 5), cue("b", 5)], { density: "chaos", bubbleSeconds: 7 })
    expect(scheduled).toHaveLength(1)
  })
})
