import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"
import { cuesFromComments, cuesFromMatches } from "@/lib/cues"
import { InnertubeClient, readClientConfig, sessionAuthorization } from "@/lib/youtube/client"
import { CommentLiker, findLikeActions } from "@/lib/youtube/like"

function sha1(text: string) {
  return createHash("sha1").update(text).digest("hex")
}

describe("readClientConfig", () => {
  it("reads the signed-in account from ytcfg", () => {
    const source = `ytcfg.set({"INNERTUBE_CLIENT_VERSION":"2.1","LOGGED_IN":true,"SESSION_INDEX":"1","DELEGATED_SESSION_ID":"999"})`
    expect(readClientConfig(source)?.account).toEqual({ sessionIndex: "1", pageId: "999" })
  })

  it("leaves the account out for signed-out pages", () => {
    const source = `ytcfg.set({"INNERTUBE_CLIENT_VERSION":"2.1","LOGGED_IN":false})`
    expect(readClientConfig(source)?.account).toBeUndefined()
  })
})

describe("sessionAuthorization", () => {
  const origin = "https://www.youtube.com"
  const now = 1_700_000_000_000

  it("hashes each SAPISID cookie variant with the time and origin", async () => {
    const cookies = "PREF=f6=40; SAPISID=abc/def; __Secure-1PAPISID=one; __Secure-3PAPISID=three"
    expect(await sessionAuthorization(cookies, origin, now)).toBe(
      [
        `SAPISIDHASH 1700000000_${sha1(`1700000000 abc/def ${origin}`)}`,
        `SAPISID1PHASH 1700000000_${sha1(`1700000000 one ${origin}`)}`,
        `SAPISID3PHASH 1700000000_${sha1(`1700000000 three ${origin}`)}`,
      ].join(" "),
    )
  })

  it("returns null without session cookies", async () => {
    expect(await sessionAuthorization("PREF=f6=40", origin, now)).toBeNull()
  })
})

// Shape of a signed-in comments page: the view model points at toolbar entities by key.
function commentsPage(likeCommand: unknown, likeState = "TOOLBAR_LIKE_STATE_INDIFFERENT") {
  const perform = (action: string) => ({ innertubeCommand: { performCommentActionEndpoint: { action } } })
  return {
    onResponseReceivedEndpoints: [
      {
        reloadContinuationItemsCommand: {
          continuationItems: [
            {
              commentThreadRenderer: {
                commentViewModel: {
                  commentViewModel: {
                    commentId: "OTHER",
                    toolbarStateKey: "state-other",
                    toolbarSurfaceKey: "surface-other",
                  },
                },
              },
            },
            {
              commentThreadRenderer: {
                commentViewModel: {
                  commentViewModel: { commentId: "C1", toolbarStateKey: "state-c1", toolbarSurfaceKey: "surface-c1" },
                },
              },
            },
          ],
        },
      },
    ],
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [
          {
            payload: {
              engagementToolbarSurfaceEntityPayload: {
                key: "surface-other",
                likeCommand: perform("LIKE_OTHER"),
                unlikeCommand: perform("UNLIKE_OTHER"),
              },
            },
          },
          {
            payload: {
              engagementToolbarSurfaceEntityPayload: {
                key: "surface-c1",
                likeCommand: likeCommand ?? perform("LIKE_C1"),
                unlikeCommand: perform("UNLIKE_C1"),
              },
            },
          },
          { payload: { engagementToolbarStateEntityPayload: { key: "state-c1", likeState } } },
        ],
      },
    },
  }
}

describe("findLikeActions", () => {
  it("finds the like and unlike actions for the requested comment", () => {
    expect(findLikeActions(commentsPage(undefined), "C1")).toEqual({ like: "LIKE_C1", unlike: "UNLIKE_C1", liked: false })
  })

  it("reports an existing like", () => {
    expect(findLikeActions(commentsPage(undefined, "TOOLBAR_LIKE_STATE_LIKED"), "C1")?.liked).toBe(true)
  })

  it("returns null when the page only offers a sign-in prompt", () => {
    const signedOut = { innertubeCommand: { clickTrackingParams: "x" } }
    expect(findLikeActions(commentsPage(signedOut), "C1")).toBeNull()
    expect(findLikeActions(commentsPage(undefined), "MISSING")).toBeNull()
  })
})

describe("CommentLiker", () => {
  const config = { clientVersion: "2.1", hl: "en", gl: "US", account: { sessionIndex: "0" } }
  const cookies = () => "SAPISID=abc"

  function fakeClient(responses: Record<string, unknown>) {
    const calls: { endpoint: string; body: Record<string, unknown>; init: RequestInit }[] = []
    const client = new InnertubeClient(config, "https://www.youtube.com", async (input, init) => {
      const endpoint = new URL(input).pathname.replace("/youtubei/v1/", "")
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      calls.push({ endpoint, body, init })
      const key = endpoint === "next" && "continuation" in body ? "comments" : endpoint
      return new Response(JSON.stringify(responses[key] ?? {}))
    })
    return { client, calls }
  }

  const watchNext = {
    contents: {
      itemSectionRenderer: {
        sectionIdentifier: "comment-item-section",
        contents: [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "TOKEN" } } } }],
      },
    },
  }

  it("loads the linked comment's actions once, then likes and unlikes it as the viewer", async () => {
    const { client, calls } = fakeClient({
      "navigation/resolve_url": { endpoint: { watchEndpoint: { videoId: "vid", params: "LC_PARAMS" } } },
      next: watchNext,
      comments: commentsPage(undefined),
      "comment/perform_comment_action": { actionResults: [{ status: "STATUS_SUCCEEDED" }] },
    })
    const liker = new CommentLiker(client, cookies, "https://www.youtube.com")
    expect(await liker.setLiked("vid", "C1", true)).toBe(true)
    expect(await liker.setLiked("vid", "C1", false)).toBe(false)

    expect(calls.map((c) => c.endpoint)).toEqual([
      "navigation/resolve_url",
      "next",
      "next",
      "comment/perform_comment_action",
      "comment/perform_comment_action",
    ])
    expect(calls[0]?.body.url).toBe("https://www.youtube.com/watch?v=vid&lc=C1")
    expect(calls[1]?.body).toMatchObject({ videoId: "vid", params: "LC_PARAMS" })
    expect(calls[3]?.body.actions).toEqual(["LIKE_C1"])
    expect(calls[4]?.body.actions).toEqual(["UNLIKE_C1"])
    for (const call of calls) {
      expect(call.init.credentials).toBe("include")
      expect(new Headers(call.init.headers).get("authorization")).toMatch(/^SAPISIDHASH \d+_[0-9a-f]{40}$/)
    }
  })

  it("does nothing when the comment already has the viewer's like", async () => {
    const { client, calls } = fakeClient({
      "navigation/resolve_url": { endpoint: { watchEndpoint: { params: "LC_PARAMS" } } },
      next: watchNext,
      comments: commentsPage(undefined, "TOOLBAR_LIKE_STATE_LIKED"),
    })
    const liker = new CommentLiker(client, cookies, "https://www.youtube.com")
    expect(await liker.setLiked("vid", "C1", true)).toBe(true)
    expect(calls.some((c) => c.endpoint === "comment/perform_comment_action")).toBe(false)
  })

  it("asks the viewer to sign in when the session cookies are missing", async () => {
    const { client } = fakeClient({})
    const liker = new CommentLiker(client, () => "", "https://www.youtube.com")
    await expect(liker.setLiked("vid", "C1", true)).rejects.toThrow("Sign in to YouTube to like comments")
  })
})

describe("cues", () => {
  it("keep the ID of the comment they came from", () => {
    const comment = { id: "C1", text: "1:05 that face", author: "@ann", likes: 3, timestamps: [{ seconds: 65, index: 0, length: 4 }] }
    expect(cuesFromComments([comment])[0]?.commentId).toBe("C1")
    expect(cuesFromMatches([{ comment, time: 10, method: "keywords" }])[0]?.commentId).toBe("C1")
  })
})
