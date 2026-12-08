import { describe, expect, it } from "vitest"
import { cuesFromComments, cuesFromMatches, scheduleCues } from "@/lib/cues"
import { buildKeywordIndex, matchByKeywords } from "@/lib/matching/keywords"
import { matchCandidates } from "@/lib/matching/types"
import { buildWindows } from "@/lib/matching/windows"
import { InnertubeClient, readClientConfig } from "@/lib/youtube/client"
import { parseCommentsPage, type VideoComment } from "@/lib/youtube/comments"
import { buildTranscriptParams, parseTranscript } from "@/lib/youtube/transcript"
import { parseWatchNext } from "@/lib/youtube/watch"
import { formatClock } from "@/lib/utils"

// Hits youtube.com. Run with LIVE=1 pnpm test tests/live.test.ts
const VIDEO = process.env.LIVE_VIDEO ?? "aircAruvnKk"

describe.skipIf(!process.env.LIVE)("live YouTube", () => {
  it("loads comments and transcript, then matches", { timeout: 60_000 }, async () => {
    const home = await (await fetch("https://www.youtube.com/", { headers: { "accept-language": "en-US" } })).text()
    const config = readClientConfig(home)
    expect(config).not.toBeNull()
    if (!config) return
    const client = new InnertubeClient(config)
    const watch = parseWatchNext(await client.post("next", { videoId: VIDEO }))
    expect(watch.commentsToken).toBeTruthy()

    const comments: VideoComment[] = []
    let token = watch.commentsToken
    for (let page = 0; page < 10 && token; page++) {
      const parsed = parseCommentsPage(await client.post("next", { continuation: token }), VIDEO)
      comments.push(...parsed.comments)
      token = parsed.nextToken
    }
    const transcript = parseTranscript(
      await client.post("get_panel", {
        panelId: "PAmodern_transcript_view",
        params: watch.transcriptParams ?? buildTranscriptParams(VIDEO),
      }),
    )
    const index = buildKeywordIndex(buildWindows(transcript))
    const candidates = matchCandidates(comments)
    const matches = matchByKeywords(index, candidates)
    const timed = cuesFromComments(comments)
    const schedule = scheduleCues([...timed, ...cuesFromMatches(matches)], { density: "normal", bubbleSeconds: 7 })

    console.log(
      JSON.stringify(
        {
          comments: comments.length,
          transcriptSegments: transcript.length,
          windows: index.windows.length,
          timestampCues: timed.length,
          candidates: candidates.length,
          keywordMatches: matches.length,
          scheduled: schedule.length,
        },
        null,
        1,
      ),
    )
    for (const m of matches.slice(0, 12)) console.log(`${formatClock(m.time)}  ${m.comment.text.slice(0, 110).replace(/\s+/g, " ")}`)
    expect(comments.length).toBeGreaterThan(50)
    expect(transcript.length).toBeGreaterThan(10)
  })
})
