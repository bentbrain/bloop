import type { VideoComment } from "../youtube/comments"

export type MatchMethod = "on-device" | "keywords"

export interface CommentMatch {
  comment: VideoComment
  time: number
  method: MatchMethod
}

/** Comments worth placing on the timeline: no timestamp of their own, a sentence or two long, no links. */
export function matchCandidates(comments: VideoComment[], limit = 150) {
  return comments
    .filter((c) => c.timestamps.length === 0)
    .filter((c) => {
      const length = c.text.trim().length
      return length >= 12 && length <= 320 && !/https?:\/\//i.test(c.text)
    })
    .sort((a, b) => b.likes - a.likes)
    .slice(0, limit)
}
