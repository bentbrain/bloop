import { Progress as ProgressPrimitive, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

function Progress({ className, ...props }: ComponentProps<typeof ProgressPrimitive>) {
  return (
    <ProgressPrimitive className={cn("w-full", className)} {...props}>
      <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-surface-line">
        <ProgressIndicator className="h-full rounded-full bg-accent transition-[width] duration-300 data-indeterminate:w-1/3 data-indeterminate:animate-pulse" />
      </ProgressTrack>
    </ProgressPrimitive>
  )
}

export { Progress }
