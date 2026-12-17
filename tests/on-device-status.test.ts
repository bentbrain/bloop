import { afterEach, describe, expect, it, vi } from "vitest"
import { buildKeywordIndex } from "@/lib/matching/keywords"
import { matchOnDevice, onDeviceStatus } from "@/lib/matching/on-device"
import { buildWindows } from "@/lib/matching/windows"
import type { VideoComment } from "@/lib/youtube/comments"

function installModel(availability: () => Promise<LanguageModelAvailability>, answer = async () => "") {
  const session: LanguageModelSession = {
    prompt: answer,
    clone: async () => session,
    destroy: () => {},
    contextWindow: 9000,
    contextUsage: 100,
  }
  globalThis.LanguageModel = { availability, create: async () => session }
}

afterEach(() => {
  globalThis.LanguageModel = undefined
  vi.useRealTimers()
})

describe("onDeviceStatus", () => {
  it("reports a browser without the Prompt API as missing", async () => {
    expect(await onDeviceStatus()).toBe("missing")
  })

  it("passes on Chrome's answer", async () => {
    installModel(async () => "downloadable")
    expect(await onDeviceStatus()).toBe("downloadable")
  })

  it("reports an error when Chrome's check throws", async () => {
    installModel(async () => {
      throw new Error("NotSupportedError")
    })
    expect(await onDeviceStatus()).toBe("error")
  })

  it("gives up after the timeout when Chrome never answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    installModel(() => new Promise(() => {}))
    const status = onDeviceStatus(20_000)
    await vi.advanceTimersByTimeAsync(19_999)
    let settled = false
    void status.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await status).toBe("timeout")
  })
})

describe("matchOnDevice answers", () => {
  const index = buildKeywordIndex(
    buildWindows([
      { start: 0, text: "Welcome back to the workshop." },
      { start: 40, text: "The hull has a crack near the stern." },
      { start: 75, text: "Now the fiberglass cloth goes on." },
    ]),
  )
  const comments: VideoComment[] = ["first", "second", "third"].map((id) => ({
    id,
    text: `${id} comment`,
    author: "@a",
    likes: 0,
    timestamps: [],
  }))

  async function run(answer: string) {
    installModel(async () => "available", async () => answer)
    const checked: string[] = []
    const matches = await matchOnDevice({
      index,
      comments,
      signal: new AbortController().signal,
      onBatch: (batch) => checked.push(...batch.checked.map((c) => c.id)),
    })
    return { matches: matches.map((m) => [m.comment.id, m.time]), checked }
  }

  it("keeps only answers that name a real comment and section, once per comment", async () => {
    const answer = JSON.stringify({
      matches: [
        { comment: 1, section: 1 },
        { comment: 1, section: 2 },
        { comment: 2, section: -1 },
        { comment: 3, section: 99 },
        { comment: 7, section: 0 },
      ],
    })
    expect(await run(answer)).toEqual({ matches: [["first", 40]], checked: ["first", "second", "third"] })
  })

  it("treats an answer that isn't the expected JSON as no matches", async () => {
    expect(await run("Sure! Here are the matches:")).toEqual({ matches: [], checked: ["first", "second", "third"] })
    expect((await run(JSON.stringify({ matches: [{ comment: "1", section: 1 }] }))).matches).toEqual([])
  })
})
