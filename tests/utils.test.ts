import { describe, expect, it } from "vitest"
import { clipText, formatClock, parseClock } from "@/lib/utils"

describe("parseClock", () => {
  it("reads seconds, m:ss and h:mm:ss", () => {
    expect(parseClock("45")).toBe(45)
    expect(parseClock("2:34")).toBe(154)
    expect(parseClock("1:02:03")).toBe(3723)
    expect(parseClock(" 0:04 ")).toBe(4)
  })

  it("rejects anything that isn't a clock", () => {
    expect(parseClock("")).toBeNull()
    expect(parseClock("soon")).toBeNull()
    expect(parseClock("1:2x")).toBeNull()
    expect(parseClock("1:-2")).toBeNull()
    expect(parseClock("1:02:03:04")).toBeNull()
  })
})

describe("formatClock", () => {
  it("shows minutes and seconds, adding hours only when needed", () => {
    expect(formatClock(0)).toBe("0:00")
    expect(formatClock(65.9)).toBe("1:05")
    expect(formatClock(3723)).toBe("1:02:03")
    expect(formatClock(-4)).toBe("0:00")
  })
})

describe("clipText", () => {
  it("collapses whitespace and leaves short text alone", () => {
    expect(clipText("  two\n\nlines  ", 20)).toBe("two lines")
  })

  it("cuts long text at a word boundary within the limit", () => {
    const clipped = clipText("the quick brown fox jumps over the lazy dog", 20)
    expect(clipped).toBe("the quick brown…")
    expect(clipped.length).toBeLessThanOrEqual(20)
  })

  it("drops trailing punctuation before the ellipsis", () => {
    expect(clipText("wait, what, really? yes indeed", 13)).toBe("wait, what…")
  })

  it("cuts mid-word when the last space is too early", () => {
    expect(clipText("a supercalifragilisticexpialidocious word", 12)).toBe("a supercali…")
  })
})
