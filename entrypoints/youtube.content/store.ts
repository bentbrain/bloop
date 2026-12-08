import type { ScheduledCue } from "@/lib/cues"

export interface VisibleCue {
  cue: ScheduledCue
  leaving: boolean
}

export interface OverlayState {
  visible: VisibleCue[]
  hidden: boolean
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
