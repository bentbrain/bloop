import { Toggle, ToggleIcon } from "@ui-sdk/react/toggle"
import { cva } from "class-variance-authority"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

/** A small pill in the bubble's byline row, drawn in the bubble's colour. */
const bubbleActionVariants = cva(
  "inline-flex h-[2.2em] shrink-0 cursor-pointer items-center justify-center gap-[0.35em] rounded-full border-[0.16em] border-(--tone) bg-white text-[0.66em] font-bold text-(--tone-ink) tabular-nums shadow-[0.16em_0.2em_0_rgb(0_0_0/0.85)] outline-none transition-[background-color,translate,box-shadow] duration-100 hover:bg-(--tone-soft) focus-visible:ring-[0.18em] focus-visible:ring-neutral-950 active:translate-y-[0.12em] active:shadow-none",
  {
    variants: {
      shape: {
        pill: "px-[0.65em]",
        icon: "w-[2.2em]",
      },
    },
    defaultVariants: { shape: "pill" },
  },
)

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

function ThumbIcon({ className, ...props }: ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-[1.3em]", className)}
      {...props}
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  )
}

function OpenIcon({ className, ...props }: ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-[1.25em]", className)}
      {...props}
    >
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  )
}

interface LikeToggleProps extends Omit<ComponentProps<typeof Toggle>, "pressed" | "onPressedChange" | "children"> {
  liked: boolean
  pending: boolean
  count: number
  onToggle: () => void
}

/** Likes the comment as the signed-in viewer. Shows the like count, including the viewer's own like. */
function LikeToggle({ liked, pending, count, onToggle, className, ...props }: LikeToggleProps) {
  return (
    <Toggle
      data-slot="bubble-like"
      aria-label={liked ? "Unlike comment" : "Like comment"}
      aria-busy={pending || undefined}
      pressed={liked}
      onPressedChange={() => {
        if (!pending) onToggle()
      }}
      className={cn(
        bubbleActionVariants({ shape: count > 0 ? "pill" : "icon" }),
        "aria-pressed:border-(--tone-ink) aria-pressed:bg-(--tone-ink) aria-pressed:text-white aria-busy:cursor-wait aria-busy:opacity-70",
        className,
      )}
      {...props}
    >
      <ToggleIcon className="flex">
        <ThumbIcon className="[[aria-pressed=true]_&]:fill-current/30" />
      </ToggleIcon>
      {count > 0 ? <span>{compact.format(count)}</span> : null}
    </Toggle>
  )
}

interface CommentLinkProps extends ComponentProps<"a"> {
  href: string
}

/** Opens the comment on YouTube in a new tab, where it sits at the top of the comments as the highlighted comment. */
function CommentLink({ className, ...props }: CommentLinkProps) {
  return (
    <a
      data-slot="bubble-comment-link"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open comment on YouTube"
      title="Open comment on YouTube"
      className={cn(bubbleActionVariants({ shape: "icon" }), className)}
      {...props}
    >
      <OpenIcon aria-hidden />
    </a>
  )
}

export { CommentLink, LikeToggle, bubbleActionVariants }
