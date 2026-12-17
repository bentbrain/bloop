import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { VideoSession } from "@/entrypoints/youtube.content/session"
import { defaultSettings, type Settings } from "@/lib/settings"
import { InnertubeClient } from "@/lib/youtube/client"
import { isRecord } from "@/lib/youtube/walk"

const VIDEO = "vid"

// Recorded shapes of the YouTube responses a session reads, trimmed to the fields the parsers use.
const watchNext = {
  contents: {
    twoColumnWatchNextResults: {
      results: {
        results: {
          contents: [
            {
              itemSectionRenderer: {
                sectionIdentifier: "comment-item-section",
                contents: [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "P1" } } } }],
              },
            },
          ],
        },
      },
      conversationBar: {
        liveChatRenderer: { isReplay: true, continuations: [{ reloadContinuationData: { continuation: "CHAT1" } }] },
      },
    },
  },
  engagementPanels: [
    {
      updateEngagementPanelContentCommand: {
        contentSourcePanelIdentifier: { tag: "PAmodern_transcript_view" },
        globalConfiguration: { params: "TRANSCRIPT" },
      },
    },
  ],
}

interface PageComment {
  id: string
  text: string
  likes?: string
  /** A timestamp link at the start of the text. */
  seconds?: number
}

function commentsPage(comments: PageComment[], next?: string) {
  return {
    onResponseReceivedEndpoints: [
      {
        appendContinuationItemsAction: {
          continuationItems: [
            ...comments.map(() => ({ commentThreadRenderer: {} })),
            ...(next ? [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: next } } } }] : []),
          ],
        },
      },
    ],
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: comments.map(({ id, text, likes, seconds }) => ({
          payload: {
            commentEntityPayload: {
              properties: {
                commentId: id,
                replyLevel: 0,
                content: {
                  content: text,
                  commandRuns:
                    seconds === undefined
                      ? []
                      : [
                          {
                            startIndex: 0,
                            length: text.indexOf(" "),
                            onTap: { innertubeCommand: { watchEndpoint: { videoId: VIDEO, startTimeSeconds: seconds } } },
                          },
                        ],
                },
              },
              author: { displayName: `@${id}` },
              toolbar: { likeCountNotliked: likes ?? "1" },
            },
          },
        })),
      },
    },
  }
}

const transcript = {
  content: [
    ["0:00", "Welcome back to the workshop. Today we're restoring an old wooden canoe."],
    ["0:12", "First we strip the varnish with a heat gun and a scraper."],
    ["0:40", "The hull has a crack near the stern, so we glue in a cedar patch."],
    ["1:15", "Now the fiberglass cloth goes on, followed by three coats of epoxy."],
    ["1:50", "Finally the canoe goes back in the lake for a test paddle."],
  ].map(([timestamp, simpleText]) => ({ transcriptSegmentViewModel: { timestamp, simpleText } })),
}

function chatPage(messages: [id: string, seconds: number, text: string][], next?: string, seek?: string) {
  return {
    continuationContents: {
      liveChatContinuation: {
        continuations: [
          ...(next ? [{ liveChatReplayContinuationData: { continuation: next } }] : []),
          ...(seek ? [{ playerSeekContinuationData: { continuation: seek } }] : []),
        ],
        actions: messages.map(([id, seconds, text]) => ({
          replayChatItemAction: {
            videoOffsetTimeMsec: String(seconds * 1000),
            actions: [
              {
                addChatItemAction: {
                  item: { liveChatTextMessageRenderer: { id, message: { runs: [{ text }] }, authorName: { simpleText: "@chat" } } },
                },
              },
            ],
          },
        })),
      },
    },
  }
}

const pages: Record<string, unknown> = {
  P1: commentsPage(
    [
      { id: "T", text: "1:05 the moment the hull cracked", seconds: 65 },
      { id: "K", text: "That cedar patch on the stern crack was so clean", likes: "50" },
      { id: "V", text: "the canoe looked lovely on the water", likes: "10" },
    ],
    "P2",
  ),
  P2: commentsPage([{ id: "T2", text: "0:12 the varnish coming off", seconds: 12 }], "P3"),
  P3: commentsPage([{ id: "T3", text: "1:50 into the lake", seconds: 110 }]),
}

interface Call {
  endpoint: string
  body: Record<string, unknown>
}

type Reply = { json: unknown; status?: number } | Error

/** A stand-in for youtube.com's API that answers from the fixtures above and records every request. */
function fakeYouTube(overrides: { watch?: Reply; transcript?: Reply; chat?: Record<string, unknown> } = {}) {
  const calls: Call[] = []
  const client = new InnertubeClient({ clientVersion: "2.1", hl: "en", gl: "US" }, "https://www.youtube.com", async (input, init) => {
    await Promise.resolve()
    init.signal?.throwIfAborted()
    const endpoint = new URL(input).pathname.replace("/youtubei/v1/", "")
    const body: unknown = JSON.parse(String(init.body))
    if (!isRecord(body)) throw new Error("request body isn't an object")
    calls.push({ endpoint, body })
    const token = typeof body.continuation === "string" ? body.continuation : ""
    let reply: Reply = { json: {}, status: 404 }
    if (endpoint === "next" && token) reply = { json: pages[token] ?? {} }
    else if (endpoint === "next") reply = overrides.watch ?? { json: watchNext }
    else if (endpoint === "get_panel") reply = overrides.transcript ?? { json: transcript }
    else if (endpoint === "live_chat/get_live_chat_replay") reply = { json: overrides.chat?.[token] ?? {} }
    if (reply instanceof Error) throw reply
    return new Response(JSON.stringify(reply.json), { status: reply.status ?? 200 })
  })
  return { client, calls }
}

function session(settings: Partial<Settings>, youtube = fakeYouTube()) {
  const s = new VideoSession(VIDEO, { ...defaultSettings, commentPages: 2, ...settings }, youtube.client, () => {})
  return { session: s, calls: youtube.calls }
}

function placed(s: VideoSession) {
  return s.cues.map((c) => [c.commentId ?? c.id, c.source, c.time]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
}

/** Gemini Nano stand-in: `availability` answers when `answer` settles, and every comment goes to section 3 (1:50). */
function installNano(answer: Promise<LanguageModelAvailability>, prompt?: () => Promise<string>) {
  const answerAll = async (input: string) => {
    const numbers = [...input.matchAll(/^\((\d+)\) /gm)].map(([, n]) => Number(n))
    return JSON.stringify({ matches: numbers.map((comment) => ({ comment, section: 3 })) })
  }
  const session: LanguageModelSession = {
    prompt: prompt ?? answerAll,
    clone: async () => session,
    destroy: () => {},
    contextWindow: 9000,
    contextUsage: 100,
  }
  globalThis.LanguageModel = { availability: () => answer, create: async () => session }
}

beforeEach(() => {
  fakeBrowser.reset()
})

afterEach(() => {
  globalThis.LanguageModel = undefined
  vi.useRealTimers()
})

describe("VideoSession", () => {
  it("reads comment pages up to the setting, places untimed comments by keywords and caches the result", async () => {
    const first = session({ matching: "keywords" })
    await first.session.start()

    expect(first.calls.map((c) => [c.endpoint, c.body.continuation ?? c.body.videoId ?? c.body.params])).toEqual([
      ["next", VIDEO],
      ["next", "P1"],
      ["next", "P2"],
      ["get_panel", "TRANSCRIPT"],
    ])
    expect(placed(first.session)).toEqual([
      ["K", "keywords", 40],
      ["T", "timestamp", 65],
      ["T2", "timestamp", 12],
    ])
    expect(first.session.status).toMatchObject({
      phase: "ready",
      matcher: "keywords",
      counts: { timestamp: 2, matched: 1, scanned: 4 },
    })

    const again = session({ matching: "keywords" })
    await again.session.start()
    expect(again.calls.map((c) => c.endpoint)).toEqual(["next"])
    expect(again.session.cues).toEqual(first.session.cues)
    expect(again.session.status).toMatchObject({ phase: "ready", matcher: "keywords", note: "Loaded from cache" })
  })

  it("skips the transcript when matching is off", async () => {
    const { session: s, calls } = session({ matching: "off" })
    await s.start()
    expect(calls.some((c) => c.endpoint === "get_panel")).toBe(false)
    expect(placed(s).map(([, source]) => source)).toEqual(["timestamp", "timestamp"])
    expect(s.status).toMatchObject({ phase: "ready", matcher: "off" })
  })

  it("shows only timestamped comments when the video has no transcript", async () => {
    const youtube = fakeYouTube({ transcript: { json: { error: { code: 400, message: "Precondition check failed." } }, status: 400 } })
    const { session: s } = session({ matching: "keywords" }, youtube)
    await s.start()
    expect(placed(s).map(([, source]) => source)).toEqual(["timestamp", "timestamp"])
    expect(s.status).toMatchObject({
      phase: "ready",
      matcher: "off",
      note: "No transcript for this video, so only timestamped comments appear",
    })
  })

  it("waits for a slow Gemini Nano status instead of settling for keywords", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    installNano(new Promise((resolve) => setTimeout(() => resolve("available"), 5000)))
    const { session: s } = session({ matching: "on-device" })
    const started = s.start()
    await vi.advanceTimersByTimeAsync(5000)
    await started

    expect(s.status).toMatchObject({ phase: "ready", matcher: "on-device", onDevice: "available" })
    // The strong keyword match stays; Nano places the comment keywords couldn't.
    expect(placed(s)).toEqual([
      ["K", "keywords", 40],
      ["T", "timestamp", 65],
      ["T2", "timestamp", 12],
      ["V", "on-device", 110],
    ])
  })

  it("uses keywords and says why when Chrome never answers about Gemini Nano", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    installNano(new Promise(() => {}))
    const { session: s } = session({ matching: "on-device" })
    const started = s.start()
    await vi.advanceTimersByTimeAsync(20_000)
    await started

    expect(s.status).toMatchObject({
      phase: "ready",
      matcher: "keywords",
      onDevice: "timeout",
      note: "Gemini Nano isn't available on this page (Chrome didn't answer within 20 seconds), so keywords were used",
    })
    expect(placed(s)).toContainEqual(["K", "keywords", 40])
  })

  it("uses keywords when the page has no Prompt API", async () => {
    const { session: s } = session({ matching: "on-device" })
    await s.start()
    expect(s.status).toMatchObject({ matcher: "keywords", onDevice: "missing" })
    expect(s.status.note).toContain("the Prompt API isn't exposed to this page")
  })

  it("keeps the keyword matches when Gemini Nano fails partway", async () => {
    installNano(Promise.resolve("available"), async () => {
      throw new Error("model crashed")
    })
    const { session: s } = session({ matching: "on-device" })
    await s.start()
    expect(s.status).toMatchObject({
      phase: "ready",
      matcher: "keywords",
      progress: null,
      note: "On-device AI stopped (model crashed), so the rest were matched by keywords",
    })
    expect(placed(s)).toContainEqual(["K", "keywords", 40])
  })

  it("shows YouTube's error message when loading fails", async () => {
    const youtube = fakeYouTube({ watch: { json: { error: { code: 403, message: "The caller does not have permission" } }, status: 403 } })
    const { session: s } = session({}, youtube)
    await s.start()
    expect(s.status).toMatchObject({ phase: "error", note: "The caller does not have permission" })
  })

  it("stays quiet when the viewer leaves the video mid-load", async () => {
    const { session: s } = session({})
    const started = s.start()
    s.dispose()
    await started
    expect(s.status.phase).toBe("loading")
    expect(s.status.note).toBeNull()
  })
})

describe("VideoSession chat replay", () => {
  const chat = {
    CHAT1: chatPage(
      [
        ["m1", 10, "the opening shot of the river is beautiful"],
        ["m2", 50, "that crack looks really bad honestly"],
        ["m3", 130, "the cedar is such a nice colour here"],
      ],
      "CHAT2",
      "SEEK",
    ),
    CHAT2: chatPage([["m4", 200, "fiberglass always takes forever to cure"]], "CHAT3"),
    SEEK: chatPage([["m9", 1000, "skipped ahead to the paddle test finally"]], "AFTER-SEEK"),
  }

  function chatRequests(calls: Call[]) {
    return calls
      .filter((c) => c.endpoint === "live_chat/get_live_chat_replay")
      .map((c) => {
        const state = c.body.currentPlayerState
        return [c.body.continuation, isRecord(state) ? state.playerOffsetMs : undefined]
      })
  }

  it("loads chat two minutes ahead of playback and adds it to the cues", async () => {
    const { session: s, calls } = session({ matching: "off" }, fakeYouTube({ chat }))
    await s.start()
    await s.ensureChat(0)
    await s.ensureChat(5)
    expect(chatRequests(calls)).toEqual([["CHAT1", "0"]])
    expect(s.cues.filter((c) => c.source === "chat").map((c) => [c.id, c.time])).toEqual([
      ["chat:m1", 7],
      ["chat:m2", 47],
      ["chat:m3", 127],
    ])
    expect(s.status.counts.chat).toBe(3)

    await s.ensureChat(20)
    expect(chatRequests(calls)).toEqual([
      ["CHAT1", "0"],
      ["CHAT2", "130000"],
    ])
  })

  it("seeks instead of paging when the viewer jumps far ahead", async () => {
    const { session: s, calls } = session({ matching: "off" }, fakeYouTube({ chat }))
    await s.start()
    await s.ensureChat(0)
    await s.ensureChat(1000)
    expect(chatRequests(calls)).toEqual([
      ["CHAT1", "0"],
      ["SEEK", "1000000"],
    ])
    expect(s.cues.map((c) => c.id)).toContain("chat:m9")
  })

  it("loads no chat when chat replay is turned off", async () => {
    const { session: s, calls } = session({ matching: "off", chatReplay: false }, fakeYouTube({ chat }))
    await s.start()
    await s.ensureChat(0)
    expect(chatRequests(calls)).toEqual([])
    expect(s.cues.some((c) => c.source === "chat")).toBe(false)
  })
})
