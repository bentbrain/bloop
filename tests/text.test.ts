import { describe, expect, it } from "vitest"
import { buildKeywordIndex, matchByKeywords, pickTimeInWindow } from "@/lib/matching/keywords"
import { features, tokenize } from "@/lib/matching/text"
import { matchCandidates } from "@/lib/matching/types"
import { buildWindows } from "@/lib/matching/windows"
import type { VideoComment } from "@/lib/youtube/comments"

function comment(id: string, text: string, likes = 1, timestamps: VideoComment["timestamps"] = []): VideoComment {
  return { id, text, author: "@a", likes, timestamps }
}

describe("tokenize", () => {
  it("keeps content words, numbers and stems, dropping filler", () => {
    expect(tokenize("I really don't like the Painting of 1080 cats, LOL")).toEqual(["paint", "1080", "cat"])
  })

  it("folds accents and plural endings so spellings match", () => {
    expect(tokenize("Café patches")).toEqual(tokenize("cafe patch"))
    expect(tokenize("glass")).toEqual(["glass"])
  })

  it("adds adjacent pairs as features", () => {
    expect(features("neural network training")).toEqual(["neural", "network", "train", "neural_network", "network_train"])
  })
})

describe("buildWindows", () => {
  it("groups segments into windows that start a new one every 30 seconds", () => {
    const windows = buildWindows([
      { start: 0, text: "a" },
      { start: 12, text: "b" },
      { start: 40, text: "c" },
      { start: 65, text: "d" },
      { start: 71, text: "e" },
    ])
    expect(windows.map((w) => [w.id, w.start, w.end, w.text])).toEqual([
      [0, 0, 40, "a b"],
      [1, 40, 71, "c d"],
      [2, 71, 76, "e"],
    ])
  })

  it("returns no windows for an empty transcript", () => {
    expect(buildWindows([])).toEqual([])
  })
})

describe("matchCandidates", () => {
  it("keeps untimed, sentence-length comments without links, most liked first", () => {
    const candidates = matchCandidates([
      comment("few", "this one is pretty good", 2),
      comment("stamped", "1:05 that face is incredible", 900, [{ seconds: 65, index: 0, length: 4 }]),
      comment("short", "first!", 50),
      comment("long", "x".repeat(321), 50),
      comment("link", "full breakdown here https://example.com/more", 50),
      comment("many", "the ending gave me chills", 40),
    ])
    expect(candidates.map((c) => c.id)).toEqual(["many", "few"])
  })
})

describe("keyword placement", () => {
  const index = buildKeywordIndex(
    buildWindows([
      { start: 0, text: "Today we restore an old wooden canoe." },
      { start: 12, text: "We strip the varnish with a heat gun and a scraper." },
      { start: 40, text: "The hull has a crack, so we glue in a cedar patch." },
      { start: 75, text: "Fiberglass cloth goes on, then a cedar patch on the bow." },
      { start: 110, text: "The canoe goes back in the lake for a paddle." },
    ]),
  )

  it("picks the segment inside a window that shares the most words", () => {
    const [first] = index.windows
    if (!first) throw new Error("no windows")
    expect(pickTimeInWindow(first, "that heat gun scraper trick")).toBe(12)
    expect(pickTimeInWindow(first, "nothing in common")).toBe(0)
  })

  it("skips a comment that fits two parts of the video equally well", () => {
    expect(matchByKeywords(index, [comment("tie", "that cedar patch though")])).toEqual([])
  })
})
