import { describe, expect, it } from "vitest"
import { cuesFromChat, cuesFromComments, scheduleCues, type Cue } from "@/lib/cues"
import type { Settings } from "@/lib/settings"
import type { ChatMessage } from "@/lib/youtube/chat"

function chat(id: string, time: number, text: string, paid?: string): ChatMessage {
  return { id, time, text, author: "@viewer", paid }
}

describe("cuesFromChat", () => {
  it("keeps one message per 20 seconds, preferring a real sentence over spam", () => {
    const cues = cuesFromChat([
      chat("spam", 21, "LOL LOL LOL"),
      chat("link", 22, "check out my channel at https://example.com right now"),
      chat("sentence", 25, "the way he caught that pass was unreal"),
      chat("later", 45, "did anyone else hear that noise in the back"),
    ])
    expect(cues.map((c) => c.id)).toEqual(["chat:sentence", "chat:later"])
  })

  it("prefers a Super Chat over any plain message in the same stretch", () => {
    const cues = cuesFromChat([
      chat("plain", 41, "what a wonderfully clear explanation of this topic"),
      chat("paid", 50, "ty", "$5.00"),
    ])
    expect(cues).toHaveLength(1)
    expect(cues[0]).toMatchObject({ id: "chat:paid", paid: "$5.00", source: "chat", likes: 0 })
  })

  it("shows a message a few seconds before it was sent, never before the video starts", () => {
    const cues = cuesFromChat([chat("early", 1, "here before the intro even starts"), chat("mid", 30, "this part is amazing honestly")])
    expect(cues.map((c) => c.time)).toEqual([0, 27])
  })
})

describe("cuesFromComments", () => {
  it("makes one cue per timestamp and clips long captions", () => {
    const long = "word ".repeat(60)
    const text = `0:10 the intro\n1:20 ${long}`
    const cues = cuesFromComments([
      {
        id: "C",
        text,
        author: "@a",
        likes: 4,
        timestamps: [
          { seconds: 10, index: 0, length: 4 },
          { seconds: 80, index: text.indexOf("1:20"), length: 4 },
        ],
      },
    ])
    expect(cues.map((c) => [c.id, c.time, c.source])).toEqual([
      ["C#0", 10, "timestamp"],
      ["C#1", 80, "timestamp"],
    ])
    expect(cues[0]?.text).toBe("the intro")
    expect(cues[1]?.text.length).toBeLessThanOrEqual(150)
    expect(cues[1]?.text.endsWith("…")).toBe(true)
  })
})

describe("scheduleCues", () => {
  const cue = (id: string, time: number, overrides: Partial<Cue> = {}): Cue => ({
    id,
    time,
    text: "short text here",
    author: "@a",
    likes: 0,
    source: "timestamp",
    ...overrides,
  })

  it("slides a cue up to 3 seconds later to keep the density's gap", () => {
    const scheduled = scheduleCues([cue("first", 10, { likes: 100 }), cue("second", 13)], { density: "normal", bubbleSeconds: 7 })
    expect(scheduled.map((c) => [c.id, c.start])).toEqual([
      ["first", 10],
      ["second", 16],
    ])
  })

  it("drops a cue that can't find room within 3 seconds", () => {
    const scheduled = scheduleCues([cue("first", 10, { likes: 100 }), cue("second", 11.5)], { density: "normal", bubbleSeconds: 7 })
    expect(scheduled.map((c) => c.id)).toEqual(["first"])
  })

  it("ranks timestamped comments over matched ones and Super Chats over plain chat", () => {
    const at = (source: Cue["source"], paid?: string) => cue(`${source}${paid ?? ""}`, 30, { source, paid, text: `${source} ${paid ?? ""}` })
    const chill: Pick<Settings, "density" | "bubbleSeconds"> = { density: "chill", bubbleSeconds: 7 }
    expect(scheduleCues([at("keywords"), at("on-device"), at("timestamp")], chill).map((c) => c.id)).toEqual(["timestamp"])
    expect(scheduleCues([at("keywords"), at("on-device")], chill).map((c) => c.id)).toEqual(["on-device"])
    expect(scheduleCues([at("chat"), at("chat", "$2")], chill).map((c) => c.id)).toEqual(["chat$2"])
  })

  it("keeps longer comments on screen longer, within half the base time either way", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ")
    const lengths = [1, 12, 17, 60].map((n, i) => {
      const [scheduled] = scheduleCues([cue(`c${i}`, 0, { text: words(n) })], { density: "chaos", bubbleSeconds: 7 })
      return scheduled ? Math.round((scheduled.end - scheduled.start) * 100) / 100 : 0
    })
    expect(lengths).toEqual([4.9, 7, 8, 10.5])
  })

  it("gives the same cue the same slot and colour every time", () => {
    const cues = Array.from({ length: 6 }, (_, i) => cue(`c${i}`, i * 20))
    const first = scheduleCues(cues, { density: "normal", bubbleSeconds: 7 })
    const second = scheduleCues([...cues].reverse(), { density: "normal", bubbleSeconds: 7 })
    expect(second.map((c) => [c.id, c.slot, c.tone])).toEqual(first.map((c) => [c.id, c.slot, c.tone]))
  })
})
