import { useSyncExternalStore } from "react"
import type { LikeState, OverlayActions, OverlayState, Store } from "@/entrypoints/youtube.content/store"
import { PopBubble } from "./pop-bubble"

const NOT_LIKED: LikeState = { liked: false, pending: false, delta: 0 }

function commentUrl(videoId: string, commentId: string) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&lc=${encodeURIComponent(commentId)}`
}

function PopOverlay({ store, actions }: { store: Store<OverlayState>; actions: OverlayActions }) {
  const state = useSyncExternalStore(store.subscribe, store.get)
  return (
    <div
      data-slot="pop-overlay"
      data-hidden={state.hidden ? "" : undefined}
      className="@container pointer-events-none absolute inset-0 z-40 overflow-hidden data-hidden:hidden"
    >
      {/* Sized in container units so bubbles scale with the player, from mini player to fullscreen. */}
      <div aria-live="polite" className="absolute inset-0 text-[clamp(12px,1.7cqw,26px)]">
        {state.visible.map(({ cue, leaving }) => {
          const { commentId } = cue
          const href = commentId && state.videoId ? commentUrl(state.videoId, commentId) : undefined
          return (
            <PopBubble
              key={cue.id}
              cue={cue}
              leaving={leaving}
              commentHref={href}
              like={href && commentId && state.canLike ? (state.likes[commentId] ?? NOT_LIKED) : undefined}
              onToggleLike={commentId ? () => actions.toggleLike(commentId) : undefined}
              onOpenComment={actions.openedComment}
              onHoldChange={(held) => actions.hold(cue.id, held)}
            />
          )
        })}
      </div>
    </div>
  )
}

export { PopOverlay }
