import { z } from "zod"
import { browser, storage } from "#imports"
import type { Cue } from "./cues"
import type { MatchingMode } from "./settings"

const CACHE_VERSION = 3
const MAX_AGE_MS = 6 * 60 * 60 * 1000

const cueSchema = z.object({
  id: z.string(),
  time: z.number(),
  text: z.string(),
  author: z.string(),
  likes: z.number(),
  source: z.enum(["timestamp", "on-device", "keywords", "chat"]),
  paid: z.string().optional(),
  commentId: z.string().optional(),
  emojis: z.record(z.string(), z.object({ url: z.string(), label: z.string() })).optional(),
})

const entrySchema = z.object({
  version: z.literal(CACHE_VERSION),
  savedAt: z.number(),
  cues: z.array(cueSchema),
  matcher: z.enum(["off", "keywords", "on-device"]),
})

type CacheKey = `local:cues:${string}`

function key(videoId: string, matching: MatchingMode, pages: number): CacheKey {
  return `local:cues:${videoId}:${matching}:${pages}`
}

/** Comment cues for a video, saved so a rewatch doesn't refetch or rematch. */
export async function readCachedCues(videoId: string, matching: MatchingMode, pages: number) {
  const raw = await storage.getItem<unknown>(key(videoId, matching, pages))
  const parsed = entrySchema.safeParse(raw)
  if (!parsed.success || Date.now() - parsed.data.savedAt > MAX_AGE_MS) return null
  return parsed.data
}

export async function writeCachedCues(
  videoId: string,
  matching: MatchingMode,
  pages: number,
  cues: Cue[],
  matcher: MatchingMode,
) {
  await storage.setItem(key(videoId, matching, pages), {
    version: CACHE_VERSION,
    savedAt: Date.now(),
    cues,
    matcher,
  })
  await pruneExpired()
}

/** Removes cached videos older than the cache lifetime, so local storage doesn't grow forever. */
async function pruneExpired() {
  const all = await browser.storage.local.get(null)
  const stale = Object.entries(all)
    .filter(([name]) => name.startsWith("cues:"))
    .filter(([, value]) => {
      const entry = entrySchema.safeParse(value)
      return !entry.success || Date.now() - entry.data.savedAt > MAX_AGE_MS
    })
    .map(([name]) => name)
  if (stale.length > 0) await browser.storage.local.remove(stale)
}
