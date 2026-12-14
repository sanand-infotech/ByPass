import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import { ArrowUpRight } from "lucide-react"

import { LinkPendingSpinner } from "@/components/shared/link-pending"
import { cn } from "@/lib/utils"

export type StatTone = "default" | "primary" | "success" | "warning" | "destructive" | "info"

const TONE: Record<StatTone, string> = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-primary/12 text-primary",
  success: "bg-success/14 text-success",
  warning: "bg-warning/16 text-warning",
  destructive: "bg-destructive/12 text-destructive",
  info: "bg-info/14 text-info",
}

/** A single headline number with a label, optional icon, hint and link. */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  href,
  active,
  className,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon?: LucideIcon
  tone?: StatTone
  href?: string
  /** Highlights the tile as the current filter. */
  active?: boolean
  className?: string
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">{label}</p>
        {Icon ? (
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", TONE[tone])}>
            <Icon className="size-4" aria-hidden />
          </span>
        ) : null}
      </div>
      <p className="font-heading mt-1 text-2xl leading-none font-bold tracking-tight tabular-nums">{value}</p>
      {hint ? <div className="text-muted-foreground mt-2 text-xs">{hint}</div> : null}
      {href ? <LinkPendingSpinner className="text-primary absolute right-3 bottom-3 size-3.5" /> : null}
      {href ? (
        <ArrowUpRight
          className="text-muted-foreground absolute right-3 bottom-3 size-3.5 opacity-0 transition-opacity group-hover:opacity-100"
          aria-hidden
        />
      ) : null}
    </>
  )

  const base = cn(
    "group bg-card surface-elevated border-border/80 relative flex flex-col rounded-2xl border p-4",
    active && "border-primary/50 ring-primary/25 ring-2",
    className
  )

  return href ? (
    <Link href={href} className={cn(base, "hover-lift hover:border-primary/35")} aria-current={active ? "true" : undefined}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  )
}

/** Responsive grid of stat tiles with a staggered entrance. */
export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("stagger-children grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4", className)}>{children}</div>
  )
}
