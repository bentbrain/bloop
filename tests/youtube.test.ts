import { describe, expect, it } from "vitest"
import { cuesFromComments } from "@/lib/cues"
import { parseChatReplayPage } from "@/lib/youtube/chat"
import { parseCommentsPage, parseCount, timedSnippets, type VideoComment } from "@/lib/youtube/comments"
import { buildTranscriptParams, parseTranscript } from "@/lib/youtube/transcript"
import { parseWatchNext } from "@/lib/youtube/watch"

function comment(text: string, stamps: [string, number][]): VideoComment {
  return {
    id: "c1",
    text,
    author: "@someone",
    likes: 10,
    timestamps: stamps.map(([label, seconds]) => ({ seconds, index: text.indexOf(label), length: label.length })),
  }
}

describe("parseCount", () => {
  it("reads abbreviated counts", () => {
    expect(parseCount("572K")).toBe(572000)
    expect(parseCount("1.2M")).toBe(1200000)
    expect(parseCount("38")).toBe(38)
    expect(parseCount("")).toBe(0)
    expect(parseCount(undefined)).toBe(0)
  })
})

describe("timedSnippets", () => {
  it("strips the timestamp from a single-moment comment", () => {
    expect(timedSnippets(comment("2:34 the dog walking in", [["2:34", 154]]))).toEqual([
      { seconds: 154, text: "the dog walking in" },
    ])
  })

  it("keeps text before the timestamp on the same line", () => {
    expect(timedSnippets(comment('"Spaghetti Bridge Theorem": 11:23', [["11:23", 683]]))).toEqual([
      { seconds: 683, text: '"Spaghetti Bridge Theorem"' },
    ])
  })

  it("closes the gap where a timestamp sat mid-sentence", () => {
    expect(timedSnippets(comment("small typo: at time 14:55, the label says x2 not x3", [["14:55", 895]]))).toEqual([
      { seconds: 895, text: "small typo: the label says x2 not x3" },
    ])
    expect(timedSnippets(comment("Quick question - 14:50, why does the cat stop there", [["14:50", 890]]))).toEqual([
      { seconds: 890, text: "Quick question, why does the cat stop there" },
    ])
  })

  it("splits a list of timestamps into one snippet per line", () => {
    const text = "Highlights\n0:10 the intro\n1:20 the big reveal"
    expect(timedSnippets(comment(text, [["0:10", 10], ["1:20", 80]]))).toEqual([
      { seconds: 10, text: "the intro" },
      { seconds: 80, text: "the big reveal" },
    ])
  })

  it("uses the rest of the comment when the timestamp sits on its own line", () => {
    expect(timedSnippets(comment("Best moment\n3:00", [["3:00", 180]]))).toEqual([{ seconds: 180, text: "Best moment" }])
  })
})

describe("parseCommentsPage", () => {
  const page = {
    onResponseReceivedEndpoints: [
      {
        appendContinuationItemsAction: {
          continuationItems: [
            { commentThreadRenderer: {} },
            { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "NEXT" } } } },
          ],
        },
      },
    ],
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [
          {
            payload: {
              commentEntityPayload: {
                properties: {
                  commentId: "A",
                  replyLevel: 0,
                  content: {
                    content: "1:05 that face",
                    commandRuns: [
                      {
                        startIndex: 0,
                        length: 4,
                        onTap: { innertubeCommand: { watchEndpoint: { videoId: "vid", startTimeSeconds: 65 } } },
                      },
                    ],
                  },
                },
                author: { displayName: "@ann" },
                toolbar: { likeCountNotliked: "1.5K" },
              },
            },
          },
          {
            payload: {
              commentEntityPayload: {
                properties: { commentId: "B", replyLevel: 1, content: { content: "a reply" } },
              },
            },
          },
          {
            payload: {
              commentEntityPayload: {
                properties: {
                  commentId: "C",
                  content: {
                    content: "see 0:30 in the other one",
                    commandRuns: [
                      {
                        startIndex: 4,
                        length: 4,
                        onTap: { innertubeCommand: { watchEndpoint: { videoId: "other", startTimeSeconds: 30 } } },
                      },
                    ],
                  },
                },
              },
            },
          },
        ],
      },
    },
  }

  it("reads top-level comments, their likes and timestamp links", () => {
    const { comments, nextToken } = parseCommentsPage(page, "vid")
    expect(nextToken).toBe("NEXT")
    expect(comments.map((c) => c.id)).toEqual(["A", "C"])
    expect(comments[0]).toMatchObject({ author: "@ann", likes: 1500, timestamps: [{ seconds: 65, index: 0, length: 4 }] })
    expect(comments[1]?.timestamps).toEqual([])
  })
})

describe("transcript", () => {
  it("builds the same panel params YouTube sends", () => {
    expect(buildTranscriptParams("aircAruvnKk")).toBe("qgkPCgthaXJjQXJ1dm5LaxgB")
  })

  it("parses transcript segments with clock timestamps", () => {
    const json = {
      content: [
        { transcriptSegmentViewModel: { simpleText: "Hello  there", timestamp: "0:04" } },
        { transcriptSegmentViewModel: { simpleText: "Later", timestamp: "1:02:03" } },
        { transcriptSegmentViewModel: { simpleText: "Bad", timestamp: "soon" } },
      ],
    }
    expect(parseTranscript(json)).toEqual([
      { start: 4, text: "Hello there" },
      { start: 3723, text: "Later" },
    ])
  })
})

describe("parseChatReplayPage", () => {
  it("reads messages, Super Chats and continuations", () => {
    const json = {
      continuationContents: {
        liveChatContinuation: {
          continuations: [
            { liveChatReplayContinuationData: { continuation: "MORE" } },
            { playerSeekContinuationData: { continuation: "SEEK" } },
          ],
          actions: [
            {
              replayChatItemAction: {
                videoOffsetTimeMsec: "12500",
                actions: [
                  {
                    clickTrackingParams: "x",
                    addChatItemAction: {
                      item: {
                        liveChatTextMessageRenderer: {
                          id: "m1",
                          message: { runs: [{ text: "let's go " }, { emoji: { emojiId: "🔥" } }] },
                          authorName: { simpleText: "@viewer" },
                        },
                      },
                    },
                  },
                ],
              },
            },
            {
              replayChatItemAction: {
                videoOffsetTimeMsec: "60000",
                actions: [
                  {
                    addChatItemAction: {
                      item: {
                        liveChatPaidMessageRenderer: {
                          id: "m2",
                          message: { runs: [{ text: "Great stream" }] },
                          authorName: { simpleText: "@fan" },
                          purchaseAmountText: { simpleText: "$5.00" },
                        },
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    }
    const page = parseChatReplayPage(json)
    expect(page.nextToken).toBe("MORE")
    expect(page.seekToken).toBe("SEEK")
    expect(page.messages).toEqual([
      { id: "m1", time: 12.5, text: "let's go 🔥", author: "@viewer", paid: undefined },
      { id: "m2", time: 60, text: "Great stream", author: "@fan", paid: "$5.00" },
    ])
  })
})

describe("parseWatchNext", () => {
  it("finds the comments token, transcript params and chat replay token", () => {
    const json = {
      contents: {
        twoColumnWatchNextResults: {
          results: {
            results: {
              contents: [
                { itemSectionRenderer: { sectionIdentifier: "other", contents: [] } },
                {
                  itemSectionRenderer: {
                    sectionIdentifier: "comment-item-section",
                    contents: [
                      { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "COMMENTS" } } } },
                    ],
                  },
                },
              ],
            },
          },
          conversationBar: {
            liveChatRenderer: {
              isReplay: true,
              continuations: [{ reloadContinuationData: { continuation: "CHAT" } }],
            },
          },
        },
      },
      engagementPanels: [
        {
          updateEngagementPanelContentCommand: {
            contentSourcePanelIdentifier: { tag: "PAmodern_transcript_view" },
            globalConfiguration: { params: "PARAMS" },
          },
        },
      ],
    }
    expect(parseWatchNext(json)).toEqual({ commentsToken: "COMMENTS", transcriptParams: "PARAMS", chatReplayToken: "CHAT" })
  })
})

describe("YouTube emoji in comments", () => {
  function emojiRun(startIndex: number, length: number, url: string, label: string) {
    return {
      startIndex,
      length,
      element: {
        type: { imageType: { image: { sources: [{ url, width: 16 }, { url: `${url}?big`, width: 48 }] } } },
        properties: { accessibilityProperties: { label } },
      },
    }
  }

  const text = ":face-purple-crying: 1:05 that face :face-purple-crying::face-purple-crying: 😂"
  const second = text.indexOf("::") + 1
  const page = {
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [
          {
            payload: {
              commentEntityPayload: {
                properties: {
                  commentId: "E",
                  content: {
                    content: text,
                    commandRuns: [
                      {
                        startIndex: text.indexOf("1:05"),
                        length: 4,
                        onTap: { innertubeCommand: { watchEndpoint: { videoId: "vid", startTimeSeconds: 65 } } },
                      },
                    ],
                    attachmentRuns: [
                      emojiRun(0, 20, "https://yt3.ggpht.com/crying", ":face-purple-crying:"),
                      emojiRun(text.indexOf(":face", 1), 20, "https://yt3.ggpht.com/crying", ":face-purple-crying:"),
                      emojiRun(second, 20, "https://yt3.ggpht.com/crying", ":face-purple-crying:"),
                      emojiRun(text.indexOf("😂"), 2, "https://www.youtube.com/emoji_u1f602.png", "😂"),
                    ],
                  },
                },
              },
            },
          },
        ],
      },
    },
  }

  it("swaps YouTube emoji for one placeholder each and keeps Unicode emoji as text", () => {
    const [comment] = parseCommentsPage(page, "vid").comments
    expect(comment?.text).toBe("\ue000 1:05 that face \ue000\ue000 😂")
    expect(comment?.emojis).toEqual({
      "\ue000": { url: "https://yt3.ggpht.com/crying?big", label: ":face-purple-crying:" },
    })
  })

  it("moves timestamp offsets past the replaced shortcodes", () => {
    const [comment] = parseCommentsPage(page, "vid").comments
    if (!comment) throw new Error("no comment")
    expect(comment.timestamps).toEqual([{ seconds: 65, index: 2, length: 4 }])
    const [cue] = cuesFromComments([comment])
    expect(cue?.text).toBe("\ue000 that face \ue000\ue000 😂")
    expect(Object.keys(cue?.emojis ?? {})).toEqual(["\ue000"])
  })
})
