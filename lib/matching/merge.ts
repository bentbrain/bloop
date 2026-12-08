import type { VideoComment } from "../youtube/comments"
import { hasSpecificContent, META_COMMENT, type KeywordMatch } from "./keywords"
import type { CommentMatch } from "./types"

/** The most comments Gemini Nano checks per video, so reading more comments doesn't make matching slower. */
export const ON_DEVICE_LIMIT = 150

/**
 * The comments worth Gemini Nano's time: ones that say something specific
 * and that keyword matching either missed or only placed weakly. Keeps the
 * order of `candidates`, so pass them most liked first.
 */
export function selectForOnDevice(candidates: VideoComment[], keywordMatches: KeywordMatch[]) {
  const strong = new Set(keywordMatches.filter((m) => m.strong).map((m) => m.comment.id))
  return candidates
    .filter((comment) => !strong.has(comment.id) && !META_COMMENT.test(comment.text) && hasSpecificContent(comment))
    .slice(0, ON_DEVICE_LIMIT)
}

/**
 * Combines keyword matches with Gemini Nano's verdicts so far. `verdicts` has
 * an entry for every comment Nano has checked: its match, or null when Nano
 * found no specific moment. Nano's verdict wins over a keyword match.
 */
export function mergeMatches(keywordMatches: CommentMatch[], verdicts: Map<string, CommentMatch | null>) {
  const merged: CommentMatch[] = []
  for (const match of keywordMatches) {
    const verdict = verdicts.get(match.comment.id)
    if (verdict === undefined) merged.push(match)
    else if (verdict) merged.push(verdict)
  }
  const placed = new Set(merged.map((m) => m.comment.id))
  for (const verdict of verdicts.values()) {
    if (verdict && !placed.has(verdict.comment.id)) merged.push(verdict)
  }
  return merged
}
