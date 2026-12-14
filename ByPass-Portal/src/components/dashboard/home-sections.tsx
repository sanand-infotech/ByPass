import Link from "next/link"
import { AlertTriangle, ArrowUpRight, Banknote, CheckCircle2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { DriverRequestsList } from "@/components/dashboard/driver-requests-list"
import { PickupList } from "@/components/dashboard/next-pickups-card"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { AttentionBlock, Block, EarningsBlock, LastCompletedTrip } from "@/lib/data/dashboard-extras"
import type { NextPickup } from "@/lib/data/dashboard"
import { completionPercent, type TodayBreakdown } from "@/lib/dashboard/summary"
import { formatMoney } from "@/lib/drivers/profile-format"
import { cn } from "@/lib/utils"

const appear =
  "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300"

function BlockError({ error }: { error?: string }) {
  return error ? <p className="text-destructive text-xs">Some of this could not be loaded: {error}</p> : null
}

function formatTime(time: string | null) {
  if (!time) return "Will call"
  const [h, m] = time.split(":")
  const hour = Number(h)
  return `${hour % 12 === 0 ? 12 : hour % 12}:${m} ${hour >= 12 ? "PM" : "AM"}`
}

/* ---------------------------- Needs attention ---------------------------- */

export function AttentionCard({ block }: { block: Block<AttentionBlock> }) {
  const { items, tickets, requests } = block.data
  return (
    <Card className={cn("gap-3", appear)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="size-4 text-warning" aria-hidden /> Needs your attention
        </CardTitle>
        <CardDescription>
          {items.length === 0 ? "Nothing is waiting on you right now." : `${items.length} thing${items.length === 1 ? "" : "s"} to follow up`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-1">
        <BlockError error={block.error} />
        {items.length === 0 ? (
          <p className="text-muted-foreground flex items-center gap-2 py-4 text-sm">
            <CheckCircle2 className="size-4 text-success" aria-hidden /> All clear
          </p>
        ) : (
          items.map((i) => (
            <Link
              key={i.key}
              href={i.href}
              className="hover:bg-muted/50 group flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <span className={cn("size-2 rounded-full", i.tone === "warning" ? "bg-warning" : "bg-primary")} />
                {i.label}
              </span>
              <span className="flex items-center gap-1.5">
                <Badge variant={i.tone === "warning" ? "default" : "secondary"} className="tabular-nums">{i.count}</Badge>
                <ArrowUpRight className="text-muted-foreground size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </Link>
          ))
        )}
        <DriverRequestsList requests={requests} />
        {tickets.length > 0 ? (
          <div className="mt-2 border-t pt-2">
            <p className="text-muted-foreground px-2 pb-1 text-xs font-medium uppercase">Latest support requests</p>
            {tickets.map((t) => (
              <Link key={t.id} href={`/support-tickets?ticket=${t.id}`} className="hover:bg-muted/50 block truncate rounded-lg px-2 py-1.5 text-sm">
                #{t.id} · {t.subject} <span className="text-muted-foreground">— {t.driverName}</span>
              </Link>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

/* ---------------------------- Today ---------------------------- */

const SEGMENTS: { key: keyof TodayBreakdown; label: string; className: string; href: string }[] = [
  { key: "completed", label: "Completed", className: "bg-success", href: "/trips?range=today&status=completed" },
  { key: "inProgress", label: "In progress", className: "bg-primary", href: "/trips?range=today&status=active" },
  { key: "upcoming", label: "Upcoming", className: "bg-muted-foreground/40", href: "/trips?range=today&status=pending" },
]

export function TodayCard({ block, pickups }: { block: Block<TodayBreakdown>; pickups: NextPickup[] }) {
  const b = block.data
  const pct = completionPercent(b)
  return (
    <Card className={cn("gap-4", appear)}>
      <CardHeader>
        <CardTitle>
          <Link href="/trips?range=today" className="hover:text-primary transition-colors">
            Today&apos;s trips
          </Link>
        </CardTitle>
        <CardDescription>
          {b.total === 0 ? "No trips scheduled today" : `${b.completed} of ${b.total} completed · ${pct}%`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <BlockError error={block.error} />
        <div
          className="bg-muted flex h-2.5 w-full overflow-hidden rounded-full"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Share of today's trips completed"
        >
          {b.total > 0
            ? SEGMENTS.map((s) => (
                <Link key={s.key} href={s.href} aria-label={`${s.label}: ${b[s.key]}`} className={cn("transition-all duration-500 hover:opacity-80", s.className)} style={{ width: `${(b[s.key] / b.total) * 100}%` }} />
              ))
            : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SEGMENTS.map((s) => (
            <Link key={s.key} href={s.href} className="hover:bg-muted/60 rounded-lg p-2 transition-colors">
              <p className="text-2xl font-bold tabular-nums">{b[s.key]}</p>
              <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <span className={cn("size-2 rounded-full", s.className)} /> {s.label}
              </p>
            </Link>
          ))}
          <Link href="/trips?range=today&status=cancelled" className="hover:bg-muted/60 rounded-lg p-2 transition-colors">
            <p className="text-2xl font-bold tabular-nums">{b.cancelled}</p>
            <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <span className="bg-destructive size-2 rounded-full" /> Cancelled
            </p>
          </Link>
        </div>
        <div className="border-t pt-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Next pickups</h3>
            <Link href="/trips?range=today&status=pending" className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline">
              All of today&apos;s trips
            </Link>
          </div>
          <PickupList pickups={pickups} />
        </div>
      </CardContent>
    </Card>
  )
}

/* ---------------------------- Earnings ---------------------------- */

export function EarningsCard({ block }: { block: Block<EarningsBlock | null> }) {
  const e = block.data
  return (
    <Card className={cn("gap-4", appear)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Banknote className="size-4" aria-hidden /> Driver earnings
        </CardTitle>
        <CardDescription>From payment runs, by trip date</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <BlockError error={block.error} />
        {!e ? (
          <p className="text-muted-foreground text-sm">No earnings data yet.</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "Today", v: e.today, href: "/driver-earnings?range=today" },
                { label: "7 days", v: e.week, href: "/driver-earnings?range=7d" },
                { label: "Lifetime", v: e.lifetime, href: "/driver-earnings?range=all" },
              ].map(({ label, v, href }) => (
                <Link key={label} href={href} className="hover:bg-muted/60 -m-1.5 rounded-lg p-1.5 transition-colors">
                  <p className="text-xl font-bold tabular-nums">{formatMoney(v.net, e.currency)}</p>
                  <p className="text-muted-foreground text-xs">{label} · {v.trips} trip{v.trips === 1 ? "" : "s"}</p>
                </Link>
              ))}
            </div>
            {e.lifetime.net > 0 ? (
              <div className="grid gap-1">
                <div
                  className="bg-muted h-2 overflow-hidden rounded-full"
                  role="progressbar"
                  aria-valuenow={Math.round((e.lifetime.paid / e.lifetime.net) * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Share of lifetime earnings already paid out"
                >
                  <div className="h-full bg-success transition-all duration-500" style={{ width: `${(e.lifetime.paid / e.lifetime.net) * 100}%` }} />
                </div>
                <p className="text-muted-foreground text-xs">
                  {formatMoney(e.lifetime.paid, e.currency)} paid · {formatMoney(e.lifetime.unpaid, e.currency)} still owed
                </p>
              </div>
            ) : null}
            <Link href="/driver-earnings" className="text-muted-foreground text-xs underline">Open Driver Earnings</Link>
          </>
        )}
      </CardContent>
    </Card>
  )
}

/* ---------------------------- Highlights ---------------------------- */

export function HighlightsCard({
  next,
  last,
}: {
  next: NextPickup | null
  last: Block<LastCompletedTrip | null>
}) {
  const l = last.data
  return (
    <Card className={cn("gap-4", appear)}>
      <CardHeader>
        <CardTitle>Trip highlights</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium uppercase">Next scheduled trip</p>
          {next ? (
            <Link href={`/trips?range=today&trip=${next.tripId}`} className="hover:bg-muted/40 block rounded-lg border p-3">
              <p className="font-semibold">{formatTime(next.time)} · {next.passengerName}</p>
              <p className="text-muted-foreground text-sm">
                {next.destinationName ? `To ${next.destinationName} · ` : ""}
                {next.driverName ? `Driver ${next.driverName}` : <span className="text-warning">No driver assigned</span>}
              </p>
            </Link>
          ) : (
            <p className="text-muted-foreground text-sm">No more trips scheduled today.</p>
          )}
        </div>
        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium uppercase">Last completed trip</p>
          <BlockError error={last.error} />
          {l ? (
            <Link href={`/trips?trip=${l.id}${l.date ? `&from=${l.date}&to=${l.date}` : ""}`} className="hover:bg-muted/40 block rounded-lg border p-3">
              <p className="font-semibold">{l.tripNumber} · {l.passengerName}</p>
              <p className="text-muted-foreground text-sm">
                {l.date ? new Date(`${l.date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                {l.time ? ` · ${formatTime(l.time)}` : ""}
                {l.driverName ? ` · ${l.driverName}` : ""}
              </p>
            </Link>
          ) : (
            <p className="text-muted-foreground text-sm">No completed trips yet.</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
