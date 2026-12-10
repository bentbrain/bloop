import type { ScheduledCue } from "@/lib/cues"

export interface VisibleCue {
  cue: ScheduledCue
  leaving: boolean
}

export interface LikeState {
  liked: boolean
  pending: boolean
  /** Change to the comment's like count made from this page. */
  delta: number
  error?: string
}

export interface OverlayState {
  visible: VisibleCue[]
  hidden: boolean
  videoId: string | null
  /** The viewer is signed in to YouTube, so bubbles offer a like button. */
  canLike: boolean
  /** Like state for each comment liked or unliked from a bubble, by comment ID. */
  likes: Readonly<Record<string, LikeState>>
}

/** What a bubble can ask the content script to do. */
export interface OverlayActions {
  toggleLike(commentId: string): void
  /** Keeps a bubble on screen while the pointer or keyboard focus is on it. */
  hold(cueId: string, held: boolean): void
  /** Called when the viewer opens a comment in a new tab. */
  openedComment(): void
}

/** A minimal external store for `useSyncExternalStore`. */
export function createStore<T>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(next: T) {
      if (Object.is(next, state)) return
      state = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type Store<T> = ReturnType<typeof createStore<T>>
