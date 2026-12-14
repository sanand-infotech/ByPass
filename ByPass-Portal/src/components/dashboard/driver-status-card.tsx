import Link from "next/link"
import { ChevronRight } from "lucide-react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { DriverStatusCounts } from "@/lib/data/dashboard"
import type { Block, ShiftBlock } from "@/lib/data/dashboard-extras"
import { cn } from "@/lib/utils"

const ROWS: { key: keyof DriverStatusCounts; label: string; dot: string; href: string }[] = [
  { key: "onShift", label: "On shift", dot: "bg-info", href: "/drivers?status=on_shift" },
  { key: "available", label: "Available", dot: "bg-success", href: "/drivers?status=available" },
  { key: "onBreak", label: "On break", dot: "bg-warning", href: "/drivers?status=on_break" },
  { key: "inactive", label: "Inactive", dot: "bg-muted-foreground/40", href: "/drivers?status=inactive" },
]

export function DriverStatusCard({ counts, shifts }: { counts: DriverStatusCounts; shifts?: Block<ShiftBlock> }) {
  const activeTotal = counts.onShift + counts.available + counts.onBreak
  const allTotal = activeTotal + counts.inactive

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>
          <Link href="/drivers" className="hover:text-primary inline-flex items-center gap-1 transition-colors">
            Driver availability
            <ChevronRight className="size-4" />
          </Link>
        </CardTitle>
        <CardDescription>
          {activeTotal} active {activeTotal === 1 ? "driver" : "drivers"}
          {counts.inactive > 0 ? ` · ${counts.inactive} inactive` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="bg-muted flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
          {ROWS.filter((r) => r.key !== "inactive" && counts[r.key] > 0).map((r) => (
            <Link
              key={r.key}
              href={r.href}
              aria-label={`${r.label}: ${counts[r.key]}`}
              className={cn("transition-all duration-500 hover:opacity-80", r.dot)}
              style={{ width: `${allTotal > 0 ? (counts[r.key] / allTotal) * 100 : 0}%` }}
            />
          ))}
        </div>
        <div className="grid gap-0.5">
          {ROWS.map((r) => (
            <Link
              key={r.key}
              href={r.href}
              className="hover:bg-muted/60 group flex items-center justify-between rounded-lg px-2 py-1.5 text-sm transition-colors"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <span className={cn("size-2.5 rounded-full", r.dot)} />
                {r.label}
              </span>
              <span className="flex items-center gap-1 font-semibold tabular-nums">
                {counts[r.key]}
                <ChevronRight className="text-muted-foreground size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </Link>
          ))}
        </div>
        {shifts ? (
          <div className="border-t pt-3">
            <p className="text-muted-foreground mb-1 text-[11px] font-bold tracking-wider uppercase">Shifts today</p>
            {shifts.error ? <p className="text-destructive text-xs">Some of this could not be loaded: {shifts.error}</p> : null}
            <div className="grid grid-cols-3 gap-1">
              {[
                { label: "On shift now", value: String(shifts.data.onShift), href: "/drivers?status=on_shift" },
                { label: "Hours driven", value: `${shifts.data.hoursToday}h`, href: "/track-record" },
                { label: "Pull events", value: String(shifts.data.pullsToday), href: "/track-record" },
              ].map((x) => (
                <Link key={x.label} href={x.href} className="hover:bg-muted/60 rounded-lg px-2 py-1.5 transition-colors">
                  <p className="text-lg font-bold tabular-nums">{x.value}</p>
                  <p className="text-muted-foreground text-xs">{x.label}</p>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
