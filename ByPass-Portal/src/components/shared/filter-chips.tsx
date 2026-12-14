import Link from "next/link"

import { LinkPendingSpinner } from "@/components/shared/link-pending"
import { cn } from "@/lib/utils"

export type FilterChip = {
  label: string
  href: string
  active: boolean
  count?: number
  tone?: "default" | "warning" | "destructive" | "success"
}

const COUNT_TONE = {
  default: "bg-muted text-muted-foreground",
  warning: "bg-warning/18 text-warning",
  destructive: "bg-destructive/14 text-destructive",
  success: "bg-success/16 text-success",
}

/** Link-based segmented filter (keeps state in the URL so it survives refresh and sharing). */
export function FilterChips({ items, label, className }: { items: FilterChip[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {items.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          scroll={false}
          aria-current={c.active ? "page" : undefined}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all",
            c.active
              ? "bg-primary text-primary-foreground border-primary shadow-xs"
              : "bg-card text-foreground/80 hover:border-primary/40 hover:text-foreground border-border"
          )}
        >
          <LinkPendingSpinner />
          {c.label}
          {c.count != null ? (
            <span
              className={cn(
                "min-w-5 rounded-full px-1.5 py-px text-center text-[10px] leading-4 tabular-nums",
                c.active ? "bg-primary-foreground/20 text-primary-foreground" : COUNT_TONE[c.tone ?? "default"]
              )}
            >
              {c.count}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  )
}
