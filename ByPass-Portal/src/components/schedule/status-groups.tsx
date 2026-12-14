"use client"

import { cn } from "@/lib/utils"
import { formatMoney } from "@/lib/drivers/profile-format"
import { STATUS_GROUP_LABEL, type StatusGroup } from "@/lib/dispatch/metrics"

export type GroupCount = { group: StatusGroup; count: number; revenue: number }

const DOT: Record<StatusGroup, string> = {
  unassigned: "bg-amber-500",
  assigned: "bg-sky-500",
  willCall: "bg-violet-500",
  inProgress: "bg-emerald-500",
  completed: "bg-muted-foreground",
  cancelled: "bg-rose-500",
}

/**
 * One chip per status group with its trip count and estimated revenue. Clicking
 * a chip shows only that group; clicking it again (or "All") shows every trip.
 */
export function StatusGroups({
  groups,
  total,
  totalRevenue,
  active,
  onChange,
}: {
  groups: GroupCount[]
  total: number
  totalRevenue: number
  active: StatusGroup | null
  onChange: (group: StatusGroup | null) => void
}) {
  const chip = (key: string, selected: boolean, onClick: () => void, children: React.ReactNode, title: string) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={title}
      className={cn(
        "flex min-w-[8.5rem] flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition-colors",
        selected ? "border-primary bg-primary/10" : "border-border/80 bg-card hover:bg-muted/60"
      )}
    >
      {children}
    </button>
  )

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Trips by status">
      {chip(
        "all",
        active == null,
        () => onChange(null),
        <>
          <span className="text-muted-foreground text-[11px] font-bold tracking-wider uppercase">All trips</span>
          <span className="text-lg leading-tight font-semibold tabular-nums">{total}</span>
          <span className="text-muted-foreground text-xs tabular-nums">{formatMoney(totalRevenue)} est.</span>
        </>,
        "Show every trip"
      )}
      {groups.map((g) =>
        chip(
          g.group,
          active === g.group,
          () => onChange(active === g.group ? null : g.group),
          <>
            <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase">
              <span className={cn("size-2 rounded-full", DOT[g.group])} aria-hidden />
              {STATUS_GROUP_LABEL[g.group]}
            </span>
            <span className="text-lg leading-tight font-semibold tabular-nums">{g.count}</span>
            <span className="text-muted-foreground text-xs tabular-nums">
              {g.group === "cancelled" ? "no revenue" : `${formatMoney(g.revenue)} est.`}
            </span>
          </>,
          `Show only ${STATUS_GROUP_LABEL[g.group].toLowerCase()} trips`
        )
      )}
    </div>
  )
}
