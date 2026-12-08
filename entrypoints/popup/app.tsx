import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control"
import { SettingRow } from "@/components/ui/setting-row"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { downloadOnDeviceModel, onDeviceStatus, type OnDeviceCheck } from "@/lib/matching/on-device"
import type { VideoStatus } from "@/lib/messages"
import { densities, matchingModes, type Density, type MatchingMode } from "@/lib/settings"
import { useSettings } from "./use-settings"
import { useVideoStatus } from "./use-video-status"

const DENSITY_LABELS: Record<Density, string> = { chill: "Chill", normal: "Normal", chaos: "Chaos" }
const MATCHING_LABELS: Record<MatchingMode, string> = { off: "Off", keywords: "Keywords", "on-device": "On-device AI" }

function isDensity(value: string | null): value is Density {
  return densities.some((d) => d === value)
}

function isMatchingMode(value: string | null): value is MatchingMode {
  return matchingModes.some((m) => m === value)
}

function firstNumber(value: number | readonly number[]) {
  return typeof value === "number" ? value : (value[0] ?? 0)
}

export function App() {
  const [settings, update] = useSettings()
  const status = useVideoStatus()
  const ids = { enabled: useId(), sound: useId(), chat: useId() }

  return (
    <main className="w-[340px] bg-surface font-sans text-ink">
      <header className="flex items-center gap-3 px-4 pt-4 pb-3">
        <Logo />
        <div>
          <h1 className="font-bubble text-xl leading-none font-black tracking-tight">Bloop</h1>
          <p className="mt-1 text-xs text-ink-muted">YouTube comments, popped onto the video.</p>
        </div>
      </header>

      <StatusCard status={status} enabled={settings.enabled} />

      <section className="divide-y divide-surface-line px-4 pb-2">
        <SettingRow
          title="Show pop-ups"
          labelFor={ids.enabled}
          control={<Switch id={ids.enabled} checked={settings.enabled} onCheckedChange={(enabled) => update({ enabled })} />}
        />
        <SettingRow
          title="Bloop sound"
          labelFor={ids.sound}
          control={<Switch id={ids.sound} checked={settings.sound} onCheckedChange={(sound) => update({ sound })} />}
        />
        <SettingRow title="How busy" description="How many bubbles can share the screen.">
          <SegmentedControl
            aria-label="How busy"
            value={settings.density}
            onValueChange={(value) => {
              if (isDensity(value)) update({ density: value })
            }}
          >
            {densities.map((density) => (
              <SegmentedControlItem key={density} value={density}>
                {DENSITY_LABELS[density]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </SettingRow>
        <SettingRow title="Time on screen" value={`${settings.bubbleSeconds} s`}>
          <Slider
            thumbLabel="Time on screen in seconds"
            min={3}
            max={12}
            step={1}
            value={settings.bubbleSeconds}
            onValueChange={(value) => update({ bubbleSeconds: firstNumber(value) })}
          />
        </SettingRow>
        <SettingRow
          title="Comments to read"
          description="More comments find more moments but take longer to load."
          value={`about ${settings.commentPages * 20}`}
        >
          <Slider
            thumbLabel="Pages of comments to read"
            min={1}
            max={50}
            step={1}
            value={settings.commentPages}
            onValueCommit={(value) => update({ commentPages: firstNumber(value) })}
          />
        </SettingRow>
        <SettingRow
          title="Live chat replay"
          description="Adds chat messages on past streams and premieres."
          labelFor={ids.chat}
          control={
            <Switch id={ids.chat} checked={settings.chatReplay} onCheckedChange={(chatReplay) => update({ chatReplay })} />
          }
        />
        <SettingRow
          title="Place untimed comments"
          description="Finds the moment a comment talks about by reading the video's transcript."
        >
          <SegmentedControl
            aria-label="Place untimed comments"
            value={settings.matching}
            onValueChange={(value) => {
              if (isMatchingMode(value)) update({ matching: value })
            }}
          >
            {matchingModes.map((mode) => (
              <SegmentedControlItem key={mode} value={mode}>
                {MATCHING_LABELS[mode]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          {settings.matching === "on-device" ? <OnDevicePanel /> : null}
        </SettingRow>
      </section>
    </main>
  )
}

function Logo() {
  return (
    <div aria-hidden className="relative size-11 shrink-0">
      <div className="absolute top-0 right-0 grid size-9 place-items-center rounded-full border-[3px] border-tone-magenta bg-white shadow-[2px_3px_0_rgb(0_0_0/0.45)]">
        <span className="font-bubble text-sm font-black text-tone-magenta-ink">!</span>
      </div>
      <div className="absolute bottom-1 left-1.5 size-2.5 rounded-full border-2 border-tone-magenta bg-white" />
      <div className="absolute bottom-0 left-0 size-1.5 rounded-full border-2 border-tone-magenta bg-white" />
    </div>
  )
}

function StatusCard({ status, enabled }: { status: VideoStatus | null; enabled: boolean }) {
  const { headline, detail, progress } = describeStatus(status, enabled)
  return (
    <section
      aria-live="polite"
      className="mx-4 mb-2 rounded-2xl border-2 border-surface-line bg-surface-raised px-4 py-3"
    >
      <p className="text-sm font-bold">{headline}</p>
      {detail ? <p className="mt-1 text-xs text-ink-muted">{detail}</p> : null}
      {progress !== undefined ? <Progress className="mt-2" aria-label="Matching progress" value={progress} /> : null}
      {status?.note ? <p className="mt-2 text-xs text-tone-yellow">{status.note}</p> : null}
    </section>
  )
}

function describeStatus(status: VideoStatus | null, enabled: boolean): {
  headline: string
  detail?: string
  progress?: number | null
} {
  if (!enabled) return { headline: "Pop-ups are off", detail: "Turn on Show pop-ups to bring them back." }
  if (!status?.videoId) return { headline: "Open a YouTube video", detail: "Bubbles appear on any youtube.com/watch page." }
  const { counts } = status
  const parts = [
    counts.timestamp ? `${counts.timestamp} timestamped` : null,
    counts.matched ? `${counts.matched} matched` : null,
    counts.chat ? `${counts.chat} from chat` : null,
  ].filter((part) => part !== null)
  const total = counts.timestamp + counts.matched + counts.chat
  switch (status.phase) {
    case "idle":
    case "loading":
      return { headline: "Reading comments…", detail: `${counts.scanned} read so far`, progress: null }
    case "matching": {
      const p = status.progress
      if (!p) return { headline: "Matching comments to the transcript…", detail: parts.join(" · "), progress: null }
      return {
        headline: "Gemini Nano is placing more comments…",
        detail: [`${p.done} of ${p.total} checked`, ...parts].join(" · "),
        progress: p.total ? (p.done / p.total) * 100 : null,
      }
    }
    case "ready":
      return {
        headline: total === 1 ? "1 pop-up for this video" : `${total} pop-ups for this video`,
        detail: parts.length ? `${parts.join(" · ")} from ${counts.scanned || "cached"} comments` : "No comment points at a moment in this video yet.",
      }
    case "error":
      return { headline: "Couldn't load comments", detail: "Reload the video page to try again." }
  }
}

const ON_DEVICE_TEXT: Record<OnDeviceCheck, string> = {
  available: "Gemini Nano is ready. Matching runs on this device.",
  downloadable: "Chrome downloads Gemini Nano once, then matching runs on this device. Keywords are used until then.",
  downloading: "Chrome is downloading Gemini Nano. Keywords are used until it finishes.",
  unavailable: "This device can't run Gemini Nano, so Bloop matches by keywords.",
  missing: "This browser doesn't have Chrome's built-in AI, so Bloop matches by keywords.",
  timeout: "Chrome didn't say whether Gemini Nano is ready. Bloop matches by keywords until it does.",
  error: "Chrome reported an error checking Gemini Nano, so Bloop matches by keywords.",
}

function OnDevicePanel() {
  const [status, setStatus] = useState<OnDeviceCheck | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void onDeviceStatus().then(setStatus)
  }, [])

  const download = async () => {
    setError(null)
    setProgress(0)
    try {
      await downloadOnDeviceModel((fraction) => setProgress(fraction * 100))
      setStatus(await onDeviceStatus())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setProgress(null)
    }
  }

  if (!status) return null
  return (
    <div className="mt-1 rounded-xl bg-surface-raised px-3 py-2.5 text-xs text-ink-muted">
      <p>{ON_DEVICE_TEXT[status]}</p>
      {progress !== null ? <Progress className="mt-2" aria-label="Model download" value={progress} /> : null}
      {(status === "downloadable" || status === "downloading") && progress === null ? (
        <Button className="mt-2" size="sm" onClick={download}>
          {status === "downloading" ? "Show download progress" : "Download Gemini Nano"}
        </Button>
      ) : null}
      {error ? <p className="mt-2 text-tone-orange">{error}</p> : null}
    </div>
  )
}
