import { Switch as SwitchPrimitive, SwitchThumb } from "@ui-sdk/react/switch"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive>) {
  return (
    <SwitchPrimitive
      className={cn(
        "inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-surface-line bg-surface-line p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface data-checked:border-accent data-checked:bg-accent data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchThumb className="size-4 rounded-full bg-ink shadow-sm transition-transform data-checked:translate-x-5 data-checked:bg-accent-ink" />
    </SwitchPrimitive>
  )
}

export { Switch }
