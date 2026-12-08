import { useSyncExternalStore } from "react"
import type { OverlayState, Store } from "@/entrypoints/youtube.content/store"
import { PopBubble } from "./pop-bubble"

function PopOverlay({ store }: { store: Store<OverlayState> }) {
  const state = useSyncExternalStore(store.subscribe, store.get)
  return (
    <div
      data-slot="pop-overlay"
      data-hidden={state.hidden ? "" : undefined}
      className="@container pointer-events-none absolute inset-0 z-40 overflow-hidden data-hidden:hidden"
    >
      {/* Sized in container units so bubbles scale with the player, from mini player to fullscreen. */}
      <div aria-live="polite" className="absolute inset-0 text-[clamp(12px,1.7cqw,26px)]">
        {state.visible.map(({ cue, leaving }) => (
          <PopBubble key={cue.id} cue={cue} leaving={leaving} />
        ))}
      </div>
    </div>
  )
}

export { PopOverlay }
