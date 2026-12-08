import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/utils"

interface SettingRowProps extends Omit<ComponentProps<"div">, "title"> {
  title: ReactNode
  description?: ReactNode
  value?: ReactNode
  control?: ReactNode
  labelFor?: string
}

/** A labelled settings line: title and optional description on the left, a control or value on the right. */
function SettingRow({ title, description, value, control, labelFor, className, children, ...props }: SettingRowProps) {
  return (
    <div data-slot="setting-row" className={cn("flex flex-col gap-2 py-3", className)} {...props}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor={labelFor} className="block text-sm font-bold text-ink">
            {title}
          </label>
          {description ? <p className="mt-0.5 text-xs text-ink-muted">{description}</p> : null}
        </div>
        {value ? <span className="shrink-0 text-xs font-bold text-accent tabular-nums">{value}</span> : null}
        {control}
      </div>
      {children}
    </div>
  )
}

export { SettingRow }
