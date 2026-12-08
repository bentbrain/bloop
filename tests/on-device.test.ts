import { afterEach, describe, expect, it } from "vitest"
import { buildKeywordIndex, matchByKeywords } from "@/lib/matching/keywords"
import { mergeMatches, selectForOnDevice } from "@/lib/matching/merge"
import { matchOnDevice } from "@/lib/matching/on-device"
import type { CommentMatch } from "@/lib/matching/types"
import { buildWindows } from "@/lib/matching/windows"
import type { VideoComment } from "@/lib/youtube/comments"

const transcript = [
  { start: 0, text: "Welcome back to the workshop. Today we're restoring an old wooden canoe." },
  { start: 12, text: "First we strip the varnish with a heat gun and a scraper." },
  { start: 40, text: "The hull has a crack near the stern, so we glue in a cedar patch." },
  { start: 75, text: "Now the fiberglass cloth goes on, followed by three coats of epoxy." },
  { start: 110, text: "Finally the canoe goes back in the lake for a test paddle." },
]
const index = buildKeywordIndex(buildWindows(transcript, 30))

function comment(id: string, text: string): VideoComment {
  return { id, text, author: "@a", likes: 1, timestamps: [] }
}

/** A stand-in for Chrome's Prompt API that records what each session was given. */
class FakeSession implements LanguageModelSession {
  static created: FakeSession[] = []
  prompts: string[] = []
  contextWindow: number
  contextUsage: number

  constructor(
    readonly system: string,
    window: number,
  ) {
    this.contextWindow = window
    this.contextUsage = Math.ceil(system.length / 3.5)
    FakeSession.created.push(this)
  }

  async prompt(input: string) {
    this.prompts.push(input)
    const numbers = [...input.matchAll(/^\((\d+)\) (.*)$/gm)]
    // Comments mentioning "nope" get -1; the rest go to section 1.
    const matches = numbers.map(([, n, text]) => ({ comment: Number(n), section: text?.includes("nope") ? -1 : 1 }))
    return JSON.stringify({ matches })
  }

  async clone() {
    return new FakeSession(this.system, this.contextWindow)
  }

  destroy() {}
}

function installFakeModel(window: number) {
  FakeSession.created = []
  globalThis.LanguageModel = {
    availability: async () => "available",
    create: async (options) => new FakeSession(options?.initialPrompts?.[0]?.content ?? "", window),
  }
}

afterEach(() => {
  globalThis.LanguageModel = undefined
})

describe("matchOnDevice", () => {
  const comments = Array.from({ length: 20 }, (_, i) => comment(`c${i}`, i === 3 ? "nope not specific" : `comment number ${i} about the cedar`))

  it("puts the transcript in the session once and sends only comments per batch", async () => {
    installFakeModel(9000)
    const batches: number[] = []
    const matches = await matchOnDevice({
      index,
      comments,
      signal: new AbortController().signal,
      onBatch: ({ checked }) => batches.push(checked.length),
    })
    expect(batches).toEqual([15, 5])
    const promptSessions = FakeSession.created.filter((s) => s.prompts.length > 0)
    expect(promptSessions).toHaveLength(2)
    for (const session of promptSessions) {
      expect(session.system).toContain("Transcript sections:")
      expect(session.system).toContain("cedar patch")
      expect(session.prompts[0]).not.toContain("Transcript sections:")
    }
    expect(matches).toHaveLength(19)
    expect(matches.every((m) => m.time === 40 && m.method === "on-device")).toBe(true)
  })

  it("sends a shortlist of sections with each batch when the transcript doesn't fit", async () => {
    installFakeModel(2400)
    const batches: number[] = []
    await matchOnDevice({
      index,
      comments,
      signal: new AbortController().signal,
      onBatch: ({ checked }) => batches.push(checked.length),
    })
    expect(batches).toEqual([8, 8, 4])
    const prompted = FakeSession.created.filter((s) => s.prompts.length > 0)
    expect(prompted.every((s) => !s.system.includes("Transcript sections:"))).toBe(true)
    expect(prompted.every((s) => s.prompts[0]?.includes("Transcript sections:"))).toBe(true)
  })
})

describe("selectForOnDevice and mergeMatches", () => {
  const strong = comment("strong", "That cedar patch on the stern crack was so clean")
  const vague = comment("vague", "the canoe looked lovely")
  const meta = comment("meta", "Thank you for this channel, the canoe looked lovely")
  const thin = comment("thin", "wow canoe")

  it("only sends Nano comments keywords missed or placed weakly", () => {
    const keyword = matchByKeywords(index, [strong, vague, meta, thin])
    expect(keyword.find((m) => m.comment.id === "strong")?.strong).toBe(true)
    expect(selectForOnDevice([strong, vague, meta, thin], keyword).map((c) => c.id)).toEqual(["vague"])
  })

  it("lets Nano's verdict replace, remove or add to keyword matches", () => {
    const a = comment("a", "x")
    const b = comment("b", "y")
    const c = comment("c", "z")
    const keyword: CommentMatch[] = [
      { comment: a, time: 10, method: "keywords" },
      { comment: b, time: 20, method: "keywords" },
    ]
    const verdicts = new Map<string, CommentMatch | null>([
      ["a", { comment: a, time: 15, method: "on-device" }],
      ["b", null],
      ["c", { comment: c, time: 30, method: "on-device" }],
    ])
    expect(mergeMatches(keyword, verdicts).map((m) => [m.comment.id, m.time, m.method])).toEqual([
      ["a", 15, "on-device"],
      ["c", 30, "on-device"],
    ])
    expect(mergeMatches(keyword, new Map())).toEqual(keyword)
  })
})
