import "@/assets/styles/tailwind.css"
import { createRoot, type Root } from "react-dom/client"
import { PopOverlay } from "@/components/overlay/pop-overlay"
import { scheduleCues, type ScheduledCue } from "@/lib/cues"
import { idleStatus, statusRequestSchema } from "@/lib/messages"
import { loadSettings, watchSettings } from "@/lib/settings"
import { playBloop } from "@/lib/sound"
import { InnertubeClient, readClientConfigFromDocument } from "@/lib/youtube/client"
import { VideoSession } from "./session"
import { createStore, type OverlayState, type VisibleCue } from "./store"

const LEAVE_SECONDS = 0.25

function currentVideoId() {
  const url = new URL(location.href)
  return url.pathname === "/watch" ? url.searchParams.get("v") : null
}

function player() {
  return document.querySelector<HTMLElement>("#movie_player")
}

function videoElement() {
  return document.querySelector<HTMLVideoElement>("#movie_player video")
}

export default defineContentScript({
  matches: ["https://www.youtube.com/*"],
  cssInjectionMode: "ui",
  runAt: "document_idle",

  async main(ctx) {
    let settings = await loadSettings()
    const client = new InnertubeClient(readClientConfigFromDocument(document), location.origin)
    const overlay = createStore<OverlayState>({ visible: [], hidden: true })
    let session: VideoSession | null = null
    let schedule: ScheduledCue[] = []
    let lastTime = 0

    const reschedule = () => {
      schedule = session ? scheduleCues(session.cues, settings) : []
    }

    const sync = () => {
      const videoId = settings.enabled ? currentVideoId() : null
      if (session?.videoId === videoId) return
      session?.dispose()
      session = null
      schedule = []
      overlay.set({ visible: [], hidden: true })
      if (!videoId) return
      const next = new VideoSession(videoId, settings, client, () => {
        if (session === next) reschedule()
      })
      session = next
      void next.start()
    }

    const ui = await createShadowRootUi<Root>(ctx, {
      name: "bloop-overlay",
      position: "inline",
      anchor: "#movie_player",
      append: "last",
      onMount(container) {
        const root = createRoot(container)
        root.render(<PopOverlay store={overlay} />)
        return root
      },
      onRemove(root) {
        root?.unmount()
      },
    })
    ui.autoMount()

    // Follow YouTube's in-page navigation between videos.
    ctx.addEventListener(window, "wxt:locationchange", sync)
    ctx.addEventListener(document, "yt-navigate-finish", sync)

    const unwatch = watchSettings((next) => {
      const reload =
        next.enabled !== settings.enabled ||
        next.matching !== settings.matching ||
        next.commentPages !== settings.commentPages ||
        next.chatReplay !== settings.chatReplay
      settings = next
      if (reload) {
        session?.dispose()
        session = null
      }
      sync()
      reschedule()
    })
    ctx.onInvalidated(() => {
      unwatch()
      session?.dispose()
    })

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!statusRequestSchema.safeParse(message).success) return
      sendResponse(session?.status ?? { ...idleStatus, videoId: currentVideoId() })
    })

    // Each frame, work out which bubbles are on screen. The store only changes when that set changes.
    const tick = () => {
      if (ctx.isInvalid) return
      const video = videoElement()
      const hidden = !session || !video || player()?.classList.contains("ad-showing") === true
      let visible: VisibleCue[] = []
      if (!hidden && video) {
        const t = video.currentTime
        void session?.ensureChat(t)
        visible = schedule
          .filter((cue) => t >= cue.start && t < cue.end + LEAVE_SECONDS)
          .map((cue) => ({ cue, leaving: t >= cue.end }))
        const jumped = Math.abs(t - lastTime) > 1
        const previous = new Set(overlay.get().visible.map((v) => v.cue.id))
        const arrived = visible.some((v) => !v.leaving && !previous.has(v.cue.id))
        if (arrived && !jumped && !video.paused && settings.sound) playBloop()
        lastTime = t
      }
      const current = overlay.get()
      if (current.hidden !== hidden || !sameVisible(current.visible, visible)) {
        overlay.set({ visible, hidden })
      }
      requestAnimationFrame(tick)
    }

    sync()
    requestAnimationFrame(tick)
  },
})

function sameVisible(a: VisibleCue[], b: VisibleCue[]) {
  if (a.length !== b.length) return false
  return a.every((item, i) => item.cue === b[i]?.cue && item.leaving === b[i]?.leaving)
}
