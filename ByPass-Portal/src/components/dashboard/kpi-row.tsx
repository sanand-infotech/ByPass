import Link from "next/link"
import { AlertTriangle, CheckCircle2, CircleDollarSign, Route, Timer, type LucideIcon } from "lucide-react"

import type { Block, KpiBlock } from "@/lib/data/dashboard-extras"
import { signedDelta } from "@/lib/dispatch/metrics"
import { DISTANCE_INFO, formatMoney, milesToUnit, type OrgMetrics } from "@/lib/metrics/units"
import { cn } from "@/lib/utils"

type Tile = {
  key: string
  label: string
  value: string
  /** "+3 vs yesterday"; null when there is nothing to compare. */
  compare: string | null
  /** Whether the change is good, bad or neither: colours the comparison only. */
  tone: "good" | "bad" | "neutral"
  icon: LucideIcon
  href: string
  title: string
}

function tone(delta: number, higherIsBetter: boolean): Tile["tone"] {
  if (delta === 0) return "neutral"
  return delta > 0 === higherIsBetter ? "good" : "bad"
}

/** The KPI row at the top of Home: today's figures against yesterday's. */
export function KpiRow({ block, metrics }: { block: Block<KpiBlock>; metrics: OrgMetrics }) {
  const { today: t, yesterday: y, lateAfterMinutes } = block.data
  const { distanceUnit: unit, currency } = metrics
  const dist = (miles: number) => milesToUnit(miles, unit)
  const money = (amount: number) => formatMoney(amount, currency)
  const vs = (s: string) => `${s} vs yesterday`
  const tiles: Tile[] = [
    {
      key: "late",
      label: "Late pickups",
      value: String(t.latePickups),
      compare: vs(signedDelta(t.latePickups, y.latePickups)),
      tone: tone(t.latePickups - y.latePickups, false),
      icon: AlertTriangle,
      href: "/schedule?range=today",
      title: `Pickups more than ${lateAfterMinutes} minutes after their time, including ones still waiting`,
    },
    {
      key: "completion",
      label: "Completed",
      value: `${t.completionPercent}%`,
      compare: `${t.completed} of ${t.trips} · ${vs(`${signedDelta(t.completionPercent, y.completionPercent)} pts`)}`,
      tone: tone(t.completionPercent - y.completionPercent, true),
      icon: CheckCircle2,
      href: "/trips?range=today&status=completed",
      title: "Share of today's trips (not cancelled) that are completed",
    },
    {
      key: "ontime",
      label: "On-time pickups",
      value: t.onTimePercent == null ? "—" : `${t.onTimePercent}%`,
      compare:
        t.onTimePercent == null
          ? "No pickups yet today"
          : y.onTimePercent == null
            ? "None yesterday"
            : vs(`${signedDelta(t.onTimePercent, y.onTimePercent)} pts`),
      tone: t.onTimePercent == null || y.onTimePercent == null ? "neutral" : tone(t.onTimePercent - y.onTimePercent, true),
      icon: Timer,
      href: "/track-record",
      title: `Pickups made within ${lateAfterMinutes} minutes of their time`,
    },
    {
      key: "miles",
      label: `${DISTANCE_INFO[unit].short === "mi" ? "Miles" : "Km"} driven`,
      value: dist(t.miles).toLocaleString(currency === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: 1 }),
      compare: vs(signedDelta(dist(t.miles), dist(y.miles), 1)),
      tone: "neutral",
      icon: Route,
      href: "/reports",
      title: `Billable ${DISTANCE_INFO[unit].plural} on today's completed trips`,
    },
    {
      key: "revenue",
      label: "Est. revenue",
      value: money(t.revenue),
      compare: t.unpriced > 0 ? `${t.unpriced} trip${t.unpriced === 1 ? "" : "s"} without rates` : vs(money(t.revenue - y.revenue)),
      tone: t.unpriced > 0 ? "neutral" : tone(t.revenue - y.revenue, true),
      icon: CircleDollarSign,
      href: "/reports",
      title: `Fixed charge plus ${DISTANCE_INFO[unit].plural} × rate for today's trips that are not cancelled`,
    },
  ]

  return (
    <section aria-label="Today at a glance" className="grid gap-3">
      {block.error ? <p className="text-destructive text-xs">Some figures could not be loaded: {block.error}</p> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((k) => (
          <Link
            key={k.key}
            href={k.href}
            title={k.title}
            className="surface-elevated bg-card hover:bg-muted/40 group flex flex-col gap-1 rounded-2xl border border-border/80 p-3.5 transition-colors max-md:last:col-span-2"
          >
            <span className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase">
              <k.icon className="size-3.5" aria-hidden />
              {k.label}
            </span>
            <span className="text-2xl font-bold tabular-nums">{k.value}</span>
            {k.compare ? (
              <span
                className={cn(
                  "text-xs tabular-nums",
                  k.tone === "good" && "text-emerald-600 dark:text-emerald-400",
                  k.tone === "bad" && "text-rose-600 dark:text-rose-400",
                  k.tone === "neutral" && "text-muted-foreground"
                )}
              >
                {k.compare}
              </span>
            ) : null}
          </Link>
        ))}
      </div>
    </section>
  )
}
