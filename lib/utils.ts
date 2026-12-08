import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Formats seconds as m:ss or h:mm:ss. */
export function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const ss = String(s).padStart(2, "0")
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}

/** Parses "1:02:03", "2:34" or "45" into seconds. Returns null for anything else. */
export function parseClock(text: string) {
  const parts = text.trim().split(":")
  if (parts.length === 0 || parts.length > 3) return null
  let total = 0
  for (const part of parts) {
    if (!/^\d{1,2}$|^\d+$/.test(part)) return null
    total = total * 60 + Number(part)
  }
  return total
}

/** Small stable string hash, used to give a cue the same bubble slot and colour every time. */
export function hashString(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** Shortens text at a word boundary and adds an ellipsis. */
export function clipText(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:!?-]+$/, "")}…`
}
