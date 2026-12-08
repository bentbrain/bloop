import { cva, type VariantProps } from "class-variance-authority"
import type { ComponentProps } from "react"
import type { ScheduledCue } from "@/lib/cues"
import { cn, hashString } from "@/lib/utils"

/** Where a bubble sits on the player. Slots stay clear of the bottom fifth, where captions and controls live. */
const popBubbleVariants = cva(
  "pointer-events-none absolute w-[31cqw] font-bubble data-leaving:animate-bubble-out motion-reduce:animate-none",
  {
    variants: {
      slot: {
        0: "left-[4%] top-[6%] origin-bottom-right",
        1: "right-[5%] top-[6%] origin-bottom-left",
        2: "left-[4%] top-[42%] origin-bottom-right",
        3: "right-[5%] top-[42%] origin-bottom-left",
        4: "left-[35%] top-[4%] origin-bottom-left",
        5: "left-[35%] top-[44%] origin-bottom-right",
      },
      tone: {
        0: "[--tone:var(--color-tone-cyan)] [--tone-soft:var(--color-tone-cyan-soft)] [--tone-ink:var(--color-tone-cyan-ink)]",
        1: "[--tone:var(--color-tone-magenta)] [--tone-soft:var(--color-tone-magenta-soft)] [--tone-ink:var(--color-tone-magenta-ink)]",
        2: "[--tone:var(--color-tone-yellow)] [--tone-soft:var(--color-tone-yellow-soft)] [--tone-ink:var(--color-tone-yellow-ink)]",
        3: "[--tone:var(--color-tone-lime)] [--tone-soft:var(--color-tone-lime-soft)] [--tone-ink:var(--color-tone-lime-ink)]",
        4: "[--tone:var(--color-tone-orange)] [--tone-soft:var(--color-tone-orange-soft)] [--tone-ink:var(--color-tone-orange-ink)]",
      },
    },
    defaultVariants: { slot: 0, tone: 0 },
  },
)

/**
 * Each bubble leans a little: the body is skewed and tilted, and the text is
 * skewed back so it stays upright. `--skew` drives both.
 */
const bubbleBodyVariants = cva(
  "relative skew-x-(--skew) animate-bubble-in rounded-[1.7em] border-[0.24em] border-(--tone) bg-linear-to-b from-white from-55% to-(--tone-soft) px-[1em] pt-[0.75em] pb-[0.7em] shadow-[0.5em_0.6em_0_rgb(0_0_0/0.85),0.9em_1.2em_1.6em_rgb(0_0_0/0.4)] [animation-delay:130ms] motion-reduce:animate-none",
  {
    variants: {
      tilt: {
        0: "-rotate-2 [--skew:-5deg]",
        1: "rotate-1 [--skew:4deg]",
        2: "rotate-2 [--skew:-3deg]",
        3: "-rotate-1 [--skew:6deg]",
      },
    },
    defaultVariants: { tilt: 0 },
  },
)

const TILT_COUNT = 4

function isTilt(value: number): value is 0 | 1 | 2 | 3 {
  return Number.isInteger(value) && value >= 0 && value < TILT_COUNT
}

/** The thought-bubble trail runs from the bubble's lower corner toward the middle of the picture. */
const trailDotVariants = cva(
  "absolute rounded-full border-[0.18em] border-(--tone) bg-white shadow-[0.22em_0.28em_0_rgb(0_0_0/0.85)] animate-dot-in motion-reduce:animate-none",
  {
    variants: {
      size: {
        lg: "-bottom-[1.6em] size-[1.15em] [animation-delay:90ms]",
        md: "-bottom-[2.7em] size-[0.78em] [animation-delay:45ms]",
        sm: "-bottom-[3.5em] size-[0.5em]",
      },
      side: { left: "", right: "" },
    },
    compoundVariants: [
      { side: "right", size: "lg", className: "right-[16%]" },
      { side: "right", size: "md", className: "right-[9%]" },
      { side: "right", size: "sm", className: "right-[3%]" },
      { side: "left", size: "lg", className: "left-[16%]" },
      { side: "left", size: "md", className: "left-[9%]" },
      { side: "left", size: "sm", className: "left-[3%]" },
    ],
  },
)

const TRAIL_SIDE = { 0: "right", 1: "left", 2: "right", 3: "left", 4: "left", 5: "right" } as const

type Slot = keyof typeof TRAIL_SIDE
type Tone = NonNullable<VariantProps<typeof popBubbleVariants>["tone"]>

function isSlot(value: number): value is Slot {
  return value in TRAIL_SIDE
}

function isTone(value: number): value is Tone {
  return Number.isInteger(value) && value >= 0 && value <= 4
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

function byline(cue: ScheduledCue) {
  if (cue.source === "chat") return cue.paid ? `${cue.author} · ${cue.paid}` : `${cue.author} in chat`
  if (cue.likes > 0) return `${cue.author} · ${compact.format(cue.likes)} likes`
  return cue.author
}

interface PopBubbleProps extends ComponentProps<"div"> {
  cue: ScheduledCue
  leaving?: boolean
}

function PopBubble({ cue, leaving = false, className, ...props }: PopBubbleProps) {
  const slot = isSlot(cue.slot) ? cue.slot : 0
  const tone = isTone(cue.tone) ? cue.tone : 0
  const side = TRAIL_SIDE[slot]
  const tiltIndex = hashString(cue.id) % TILT_COUNT
  const tilt = isTilt(tiltIndex) ? tiltIndex : 0
  return (
    <div
      data-slot="pop-bubble"
      data-source={cue.source}
      data-leaving={leaving ? "" : undefined}
      className={cn(popBubbleVariants({ slot, tone }), className)}
      {...props}
    >
      <div data-slot="pop-bubble-body" className={bubbleBodyVariants({ tilt })}>
        <span
          aria-hidden
          className="absolute top-[0.35em] left-[0.9em] h-[0.42em] w-[2.4em] -rotate-6 rounded-full bg-(--tone-soft)"
        />
        <div className="relative skew-x-[calc(var(--skew)*-1)]">
          <p className="text-[1em] leading-[1.22] font-black tracking-[-0.005em] text-pretty text-neutral-950 [overflow-wrap:anywhere]">
            {cue.text}
          </p>
          {cue.author ? (
            <p className="mt-[0.45em] truncate text-[0.66em] font-bold tracking-wide text-(--tone-ink) uppercase">
              {byline(cue)}
            </p>
          ) : null}
        </div>
      </div>
      {/* After the body, so the dots paint over its drop shadow. */}
      <span data-slot="pop-bubble-trail" aria-hidden className={trailDotVariants({ size: "sm", side })} />
      <span data-slot="pop-bubble-trail" aria-hidden className={trailDotVariants({ size: "md", side })} />
      <span data-slot="pop-bubble-trail" aria-hidden className={trailDotVariants({ size: "lg", side })} />
    </div>
  )
}

export { PopBubble, popBubbleVariants }
