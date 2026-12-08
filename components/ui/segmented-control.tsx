import {
  SegmentedControl as SegmentedControlPrimitive,
  SegmentedControlIndicator,
  SegmentedControlItem as SegmentedControlItemPrimitive,
} from "@ui-sdk/react/segmented-control"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/utils"

interface SegmentedControlProps extends Omit<ComponentProps<typeof SegmentedControlPrimitive>, "children"> {
  children?: ReactNode
}

function SegmentedControl({ className, children, ...props }: SegmentedControlProps) {
  return (
    <SegmentedControlPrimitive
      className={cn("relative grid auto-cols-fr grid-flow-col rounded-full bg-surface-line/60 p-1", className)}
      {...props}
    >
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-full bg-accent shadow transition-all duration-200 ease-out not-data-visible:opacity-0 motion-reduce:transition-none" />
      {children}
    </SegmentedControlPrimitive>
  )
}

function SegmentedControlItem({ className, ...props }: ComponentProps<typeof SegmentedControlItemPrimitive>) {
  return (
    <SegmentedControlItemPrimitive
      className={cn(
        "relative z-10 rounded-full px-2 py-1 text-xs font-bold text-ink-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ink data-checked:text-accent-ink data-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  )
}

export { SegmentedControl, SegmentedControlItem }
