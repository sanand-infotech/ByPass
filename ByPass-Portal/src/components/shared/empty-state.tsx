import type { LucideIcon } from "lucide-react"
import { Inbox } from "lucide-react"

import { cn } from "@/lib/utils"

/** Friendly placeholder for an empty list, table or search result. */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: LucideIcon
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        "bg-card/60 flex flex-col items-center justify-center rounded-2xl border border-dashed text-center",
        compact ? "gap-2 p-6" : "min-h-56 gap-3 p-10",
        className
      )}
    >
      <span className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-2xl">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="max-w-sm">
        <p className="text-sm font-semibold">{title}</p>
        {description ? <div className="text-muted-foreground mt-1 text-sm">{description}</div> : null}
      </div>
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  )
}
