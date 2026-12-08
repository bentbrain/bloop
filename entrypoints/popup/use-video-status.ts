import { useEffect, useState } from "react"
import { STATUS_REQUEST, statusSchema, type VideoStatus } from "@/lib/messages"

/** Asks the YouTube tab in front for its pop-up status, twice a second while the popup is open. */
export function useVideoStatus() {
  const [status, setStatus] = useState<VideoStatus | null>(null)
  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true })
      // Without the "tabs" permission the URL isn't visible; tabs without the content script reject the message instead.
      if (tab?.id === undefined) {
        if (!cancelled) setStatus(null)
        return
      }
      try {
        const response: unknown = await browser.tabs.sendMessage(tab.id, { type: STATUS_REQUEST })
        const parsed = statusSchema.safeParse(response)
        if (!cancelled) setStatus(parsed.success ? parsed.data : null)
      } catch {
        if (!cancelled) setStatus(null)
      }
    }
    void poll()
    const timer = setInterval(poll, 500)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])
  return status
}
