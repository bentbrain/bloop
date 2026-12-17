import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { readCachedCues, writeCachedCues } from "@/lib/cache"
import type { Cue } from "@/lib/cues"
import { defaultSettings, loadSettings, saveSettings, watchSettings, type Settings } from "@/lib/settings"

const HOUR = 60 * 60 * 1000

const cues: Cue[] = [
  { id: "C#0", time: 65, text: "that face", author: "@ann", likes: 3, source: "timestamp", commentId: "C" },
  { id: "chat:m1", time: 9.5, text: "let's go", author: "@viewer", likes: 0, source: "chat", paid: "$5.00" },
]

beforeEach(() => {
  fakeBrowser.reset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("cue cache", () => {
  it("returns saved cues for the same video, matching mode and page count", async () => {
    await writeCachedCues("vid", "on-device", 25, cues, "keywords")
    expect(await readCachedCues("vid", "on-device", 25)).toMatchObject({ cues, matcher: "keywords" })
    expect(await readCachedCues("vid", "keywords", 25)).toBeNull()
    expect(await readCachedCues("vid", "on-device", 10)).toBeNull()
    expect(await readCachedCues("other", "on-device", 25)).toBeNull()
  })

  it("ignores entries older than six hours", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(0)
    await writeCachedCues("vid", "keywords", 25, cues, "keywords")
    vi.setSystemTime(6 * HOUR)
    expect(await readCachedCues("vid", "keywords", 25)).not.toBeNull()
    vi.setSystemTime(6 * HOUR + 1)
    expect(await readCachedCues("vid", "keywords", 25)).toBeNull()
  })

  it("ignores entries saved by an older version", async () => {
    await fakeBrowser.storage.local.set({
      "cues:vid:keywords:25": { version: 2, savedAt: Date.now(), cues, matcher: "keywords" },
    })
    expect(await readCachedCues("vid", "keywords", 25)).toBeNull()
  })

  it("removes expired and unreadable videos when saving, keeping fresh ones and other data", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(0)
    await writeCachedCues("old", "keywords", 25, cues, "keywords")
    vi.setSystemTime(5 * HOUR)
    await writeCachedCues("recent", "keywords", 25, cues, "keywords")
    await fakeBrowser.storage.local.set({ "cues:broken:keywords:25": { version: 1 }, unrelated: { keep: true } })

    vi.setSystemTime(7 * HOUR)
    await writeCachedCues("new", "keywords", 25, cues, "keywords")

    const keys = Object.keys(await fakeBrowser.storage.local.get(null)).sort()
    expect(keys).toEqual(["cues:new:keywords:25", "cues:recent:keywords:25", "unrelated"])
  })
})

describe("settings", () => {
  it("uses the defaults when nothing is saved", async () => {
    expect(await loadSettings()).toEqual<Settings>({
      enabled: true,
      sound: true,
      density: "normal",
      bubbleSeconds: 7,
      commentPages: 25,
      chatReplay: true,
      matching: "on-device",
    })
    expect(defaultSettings).toEqual(await loadSettings())
  })

  it("replaces each invalid saved value with its default and keeps the valid ones", async () => {
    await fakeBrowser.storage.sync.set({
      settings: { sound: false, density: "wild", bubbleSeconds: 99, commentPages: 2.5, matching: "keywords", extra: 1 },
    })
    expect(await loadSettings()).toEqual<Settings>({
      ...defaultSettings,
      sound: false,
      matching: "keywords",
    })
  })

  it("falls back to the defaults when the saved value isn't an object", async () => {
    await fakeBrowser.storage.sync.set({ settings: "corrupted" })
    expect(await loadSettings()).toEqual(defaultSettings)
  })

  it("merges a change into the saved settings", async () => {
    await saveSettings({ density: "chaos" })
    const next = await saveSettings({ bubbleSeconds: 10 })
    expect(next).toEqual({ ...defaultSettings, density: "chaos", bubbleSeconds: 10 })
    expect(await loadSettings()).toEqual(next)
  })

  it("reports changes made elsewhere as parsed settings", async () => {
    const seen: Settings[] = []
    const unwatch = watchSettings((settings) => seen.push(settings))
    await fakeBrowser.storage.sync.set({ settings: { density: "chill", bubbleSeconds: 1 } })
    unwatch()
    expect(seen).toEqual([{ ...defaultSettings, density: "chill" }])
  })
})
