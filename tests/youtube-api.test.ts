import { describe, expect, it } from "vitest"
import { parseChatReplayPage } from "@/lib/youtube/chat"
import { InnertubeClient, InnertubeError, readClientConfig } from "@/lib/youtube/client"
import { parseCommentsPage } from "@/lib/youtube/comments"
import { parseTranscript } from "@/lib/youtube/transcript"
import { parseWatchNext } from "@/lib/youtube/watch"

describe("readClientConfig", () => {
  it("reads the client version, locale and visitor ID", () => {
    const source = `ytcfg.set({"INNERTUBE_CLIENT_VERSION":"2.2","INNERTUBE_CONTEXT_HL":"de","INNERTUBE_CONTEXT_GL":"AT","VISITOR_DATA":"Cgt2"})`
    expect(readClientConfig(source)).toEqual({ clientVersion: "2.2", hl: "de", gl: "AT", visitorData: "Cgt2", account: undefined })
  })

  it("returns null for a page without the client version", () => {
    expect(readClientConfig(`ytcfg.set({"INNERTUBE_CONTEXT_HL":"en"})`)).toBeNull()
  })
})

describe("InnertubeClient", () => {
  function recordingClient(reply: () => Response) {
    const requests: { url: string; init: RequestInit }[] = []
    const client = new InnertubeClient({ clientVersion: "2.2", hl: "de", gl: "AT", visitorData: "Cgt2" }, "https://www.youtube.com", async (url, init) => {
      requests.push({ url, init })
      return reply()
    })
    return { client, requests }
  }

  it("sends anonymous requests with the web client context", async () => {
    const { client, requests } = recordingClient(() => new Response(JSON.stringify({ ok: 1 })))
    expect(await client.post("next", { videoId: "vid" })).toEqual({ ok: 1 })

    const [request] = requests
    expect(request?.url).toBe("https://www.youtube.com/youtubei/v1/next?prettyPrint=false")
    expect(request?.init.credentials).toBe("omit")
    const headers = new Headers(request?.init.headers)
    expect(headers.get("x-youtube-client-version")).toBe("2.2")
    expect(headers.get("x-goog-visitor-id")).toBe("Cgt2")
    expect(headers.has("authorization")).toBe(false)
    expect(JSON.parse(String(request?.init.body))).toEqual({
      context: { client: { clientName: "WEB", clientVersion: "2.2", hl: "de", gl: "AT", visitorData: "Cgt2" } },
      videoId: "vid",
    })
  })

  it("throws YouTube's own error message, even on a 200 response", async () => {
    const { client } = recordingClient(() => new Response(JSON.stringify({ error: { code: 400, message: "Invalid argument" } })))
    const failure = client.post("get_panel", {})
    await expect(failure).rejects.toThrow(InnertubeError)
    await expect(failure).rejects.toThrow("Invalid argument")
  })

  it("names the status and endpoint when the error has no message", async () => {
    const { client } = recordingClient(() => new Response("{}", { status: 503 }))
    await expect(client.post("next", {})).rejects.toMatchObject({ status: 503, message: "YouTube returned 503 for next" })
  })
})

describe("parseCommentsPage", () => {
  it("follows a 'Show more' button when the page has no continuation endpoint", () => {
    const page = {
      onResponseReceivedEndpoints: [
        {
          reloadContinuationItemsCommand: {
            continuationItems: [
              { commentThreadRenderer: {} },
              { continuationItemRenderer: { button: { buttonRenderer: { command: { continuationCommand: { token: "MORE" } } } } } },
            ],
          },
        },
      ],
    }
    expect(parseCommentsPage(page, "vid")).toEqual({ comments: [], nextToken: "MORE" })
  })

  it("has no next token on the last page", () => {
    const page = { onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: [{ commentThreadRenderer: {} }] } }] }
    expect(parseCommentsPage(page, "vid").nextToken).toBeUndefined()
  })
})

describe("parseWatchNext", () => {
  it("ignores the chat of a stream that is still live", () => {
    const json = {
      contents: {
        conversationBar: {
          liveChatRenderer: { isReplay: false, continuations: [{ reloadContinuationData: { continuation: "LIVE" } }] },
        },
      },
    }
    expect(parseWatchNext(json)).toEqual({})
  })

  it("leaves out the comments token when comments are turned off", () => {
    const json = {
      contents: [
        { itemSectionRenderer: { sectionIdentifier: "comment-item-section", contents: [{ messageRenderer: { text: "Comments are turned off." } }] } },
      ],
    }
    expect(parseWatchNext(json).commentsToken).toBeUndefined()
  })
})

describe("parseTranscript", () => {
  it("returns segments in time order and skips empty lines", () => {
    const json = {
      content: [
        { transcriptSegmentViewModel: { simpleText: "second", timestamp: "0:10" } },
        { transcriptSegmentViewModel: { simpleText: "   ", timestamp: "0:12" } },
        { transcriptSegmentViewModel: { simpleText: "first", timestamp: "0:02" } },
      ],
    }
    expect(parseTranscript(json)).toEqual([
      { start: 2, text: "first" },
      { start: 10, text: "second" },
    ])
    expect(parseTranscript(null)).toEqual([])
  })
})

describe("parseChatReplayPage", () => {
  function replay(offset: string, item: unknown) {
    return { replayChatItemAction: { videoOffsetTimeMsec: offset, actions: [{ addChatItemAction: { item } }] } }
  }

  it("drops channel emoji, skips messages left empty and ignores other chat items", () => {
    const json = {
      actions: [
        replay("1000", {
          liveChatTextMessageRenderer: {
            id: "a",
            message: { runs: [{ emoji: { emojiId: "UC/custom", isCustomEmoji: true } }] },
          },
        }),
        replay("2000", {
          liveChatTextMessageRenderer: {
            id: "b",
            message: { runs: [{ text: "nice " }, { emoji: { emojiId: "UC/custom", isCustomEmoji: true } }, { text: " one" }] },
          },
        }),
        replay("3000", { liveChatMembershipItemRenderer: { id: "c", headerSubtext: { simpleText: "Welcome!" } } }),
      ],
    }
    expect(parseChatReplayPage(json)).toEqual({
      messages: [{ id: "b", time: 2, text: "nice one", author: "", paid: undefined }],
      nextToken: undefined,
      seekToken: undefined,
    })
  })
})
