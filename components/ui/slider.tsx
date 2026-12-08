import {
  Slider as SliderPrimitive,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

interface SliderProps extends ComponentProps<typeof SliderPrimitive> {
  thumbLabel: string
}

function Slider({ className, thumbLabel, ...props }: SliderProps) {
  return (
    <SliderPrimitive className={cn("w-full data-disabled:opacity-50", className)} {...props}>
      <SliderControl className="flex h-6 w-full touch-none items-center">
        <SliderTrack className="relative h-1.5 w-full rounded-full bg-surface-line">
          <SliderIndicator className="rounded-full bg-accent" />
          <SliderThumb
            aria-label={thumbLabel}
            className="size-4 rounded-full border-2 border-accent bg-ink shadow-md outline-none has-focus-visible:ring-2 has-focus-visible:ring-accent has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-surface data-dragging:scale-110"
          />
        </SliderTrack>
      </SliderControl>
    </SliderPrimitive>
  )
}

export { Slider }
