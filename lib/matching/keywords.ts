import { features, tokenize } from "./text"
import type { CommentMatch } from "./types"
import type { TranscriptWindow } from "./windows"
import type { VideoComment } from "../youtube/comments"

export interface KeywordIndex {
  windows: TranscriptWindow[]
  idf: Map<string, number>
  vectors: Map<string, number>[]
  norms: number[]
  maxIdf: number
  /** Words found in at most a fifth of the windows score at least this. */
  distinctiveIdf: number
}

export function buildKeywordIndex(windows: TranscriptWindow[]): KeywordIndex {
  const df = new Map<string, number>()
  const counts = windows.map((w) => {
    const tf = new Map<string, number>()
    for (const f of features(w.text)) tf.set(f, (tf.get(f) ?? 0) + 1)
    for (const f of tf.keys()) df.set(f, (df.get(f) ?? 0) + 1)
    return tf
  })
  const n = windows.length
  const idf = new Map<string, number>()
  for (const [f, d] of df) idf.set(f, Math.log((n + 1) / (d + 1)) + 1)
  const vectors = counts.map((tf) => {
    const v = new Map<string, number>()
    for (const [f, c] of tf) v.set(f, (1 + Math.log(c)) * (idf.get(f) ?? 0))
    return v
  })
  const norms = vectors.map((v) => Math.sqrt([...v.values()].reduce((sum, x) => sum + x * x, 0)) || 1)
  return {
    windows,
    idf,
    vectors,
    norms,
    maxIdf: Math.log((n + 1) / 2) + 1,
    distinctiveIdf: Math.log((n + 1) / (Math.max(2, n * 0.2) + 1)) + 1,
  }
}

export interface WindowScore {
  window: TranscriptWindow
  score: number
  shared: string[]
}

/** Ranks transcript windows by TF-IDF cosine similarity to a comment. */
export function rankWindows(index: KeywordIndex, text: string): WindowScore[] {
  const query = new Set(features(text))
  let queryNorm = 0
  for (const f of query) queryNorm += (index.idf.get(f) ?? 0) ** 2
  queryNorm = Math.sqrt(queryNorm) || 1
  const scores: WindowScore[] = []
  index.vectors.forEach((vector, i) => {
    let dot = 0
    const shared: string[] = []
    for (const f of query) {
      const w = vector.get(f)
      if (w === undefined) continue
      dot += w * (index.idf.get(f) ?? 0)
      shared.push(f)
    }
    const window = index.windows[i]
    if (dot > 0 && window) scores.push({ window, score: dot / (queryNorm * (index.norms[i] ?? 1)), shared })
  })
  return scores.sort((a, b) => b.score - a.score)
}

/** Picks the segment inside a window that shares the most words with the comment. */
export function pickTimeInWindow(window: TranscriptWindow, text: string) {
  const query = new Set(features(text))
  let best = window.segments[0]
  let bestOverlap = 0
  for (const segment of window.segments) {
    const overlap = features(segment.text).filter((f) => query.has(f)).length
    if (overlap > bestOverlap) {
      best = segment
      bestOverlap = overlap
    }
  }
  return best?.start ?? window.start
}

const MIN_SCORE = 0.14
/** A keyword match this clear is trusted as is; weaker ones are worth a second look from Gemini Nano. */
const STRONG_SCORE = 0.35

/** Comments about the video as a whole, the creator or the viewer, which keyword overlap tends to misplace. */
export const META_COMMENT =
  /\b(years? ago|years? later|in 20\d\d|20\d\d|thank(s| you)|subscribe|this (video|channel|series|playlist)|your (videos?|channel|lessons?|content|work)|(best|great|amazing) (video|explanation|intro|introduction|teacher|channel)|college|university|my (exam|class|course))\b/i

/**
 * Places comments by keyword overlap with the transcript. It only keeps
 * confident matches: at least two shared words that are specific to part of
 * the video (or one rare, long word) and a clear winner over the next best window.
 */
export function matchByKeywords(index: KeywordIndex, comments: VideoComment[]): KeywordMatch[] {
  const matches: KeywordMatch[] = []
  for (const comment of comments) {
    if (META_COMMENT.test(comment.text)) continue
    const [best, second] = rankWindows(index, comment.text)
    if (!best || best.score < MIN_SCORE) continue
    if (second && second.score > best.score * 0.8) continue
    const words = best.shared.filter((f) => !f.includes("_") && (index.idf.get(f) ?? 0) >= index.distinctiveIdf)
    const rareWord = words.some((f) => f.length >= 5 && (index.idf.get(f) ?? 0) >= index.maxIdf * 0.85)
    if (words.length < 2 && !rareWord) continue
    const strong = best.score >= STRONG_SCORE && words.length >= 2 && (!second || second.score <= best.score * 0.6)
    matches.push({ comment, time: pickTimeInWindow(best.window, comment.text), method: "keywords", strong })
  }
  return matches
}

export interface KeywordMatch extends CommentMatch {
  /** High score, two or more specific shared words and a wide margin over the runner-up. */
  strong: boolean
}

/** Whether a comment has enough content words to point at a moment at all. */
export function hasSpecificContent(comment: VideoComment) {
  return new Set(tokenize(comment.text)).size >= 2
}
