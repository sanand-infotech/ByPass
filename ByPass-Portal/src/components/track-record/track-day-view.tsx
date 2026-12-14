"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Car,
  CheckCircle2,
  Clock,
  Coffee,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  Moon,
  Route,
  Timer,
  User,
  WifiOff,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DAY_COLORS,
  STOP_COLORS,
  STOP_STATUS_TEXT,
  stopTone,
} from "@/components/track-record/track-day-map-inner"
import { getDriverDayAction } from "@/lib/actions/track-record"
import type { DriverDayTrack, LatLon } from "@/lib/data/track-record"
import type { TimelineEntry } from "@/lib/track/day"
import type { DayStop } from "@/lib/track/stops"
import { cn } from "@/lib/utils"

// MapLibre touches `window` at module init — must never run during SSR.
const TrackDayMapInner = dynamic(() => import("@/components/track-record/track-day-map-inner"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
})

const REFRESH_MS = 60_000

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const formatTime = (iso: string) => timeFmt.format(new Date(iso))

function duration(min: number) {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** The viewer's UTC offset on that date (so DST is right for past days). */
function offsetFor(date: string) {
  return -new Date(`${date}T12:00:00`).getTimezoneOffset()
}

type Load = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; day: DriverDayTrack; at: number }

/**
 * Track Record → Whole day: everything the driver did on the date, from the
 * positions their app reported while online plus trip breadcrumbs — drives
 * (green on a trip, blue between trips), stops, breaks and pull-out / pull-in —
 * on one map with a timeline beside it. Refreshes every minute for today.
 */
export function TrackDayView({
  driverId,
  date,
  live,
}: {
  driverId: number
  date: string
  live: LatLon | null
}) {
  const [state, setState] = useState<Load>({ status: "loading" })
  const [selected, setSelected] = useState<number | null>(null)
  const [selectedStop, setSelectedStop] = useState<string | null>(null)
  const [panel, setPanel] = useState<"stops" | "timeline">("stops")
  const [filter, setFilter] = useState<StopFilter>("all")
  const [refreshing, setRefreshing] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const listRef = useRef<HTMLOListElement>(null)

  // A new driver or date starts from a clean slate.
  const [prevKey, setPrevKey] = useState(`${driverId}-${date}`)
  if (prevKey !== `${driverId}-${date}`) {
    setPrevKey(`${driverId}-${date}`)
    setState({ status: "loading" })
    setSelected(null)
    setSelectedStop(null)
  }

  useEffect(() => {
    let alive = true
    const fetchDay = (quiet: boolean) =>
      getDriverDayAction(driverId, date, offsetFor(date))
        .catch(() => ({ ok: false as const, error: "Couldn't load the day. Check your connection and try again." }))
        .then((res) => {
          if (!alive) return
          setRefreshing(false)
          if (res.ok) setState({ status: "ready", day: res.day, at: Date.now() })
          // A failed background refresh keeps showing the last good data.
          else if (!quiet) setState({ status: "error", error: res.error })
        })

    void fetchDay(reloadKey > 0)
    const timer =
      date === localToday()
        ? window.setInterval(() => {
            if (document.visibilityState !== "visible") return
            setRefreshing(true)
            void fetchDay(true)
          }, REFRESH_MS)
        : undefined
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [driverId, date, reloadKey])

  const reload = () => {
    setRefreshing(true)
    setReloadKey((k) => k + 1)
  }

  const select = useCallback((i: number | null) => {
    setSelected((cur) => (cur === i ? null : i))
    setSelectedStop(null)
    if (i != null) {
      setPanel("timeline")
      requestAnimationFrame(() =>
        listRef.current?.querySelector(`[data-entry="${i}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })
      )
    }
  }, [])

  const selectStop = useCallback((key: string | null) => {
    setSelectedStop((cur) => (cur === key ? null : key))
    setSelected(null)
    if (key != null) {
      setPanel("stops")
      requestAnimationFrame(() =>
        listRef.current?.querySelector(`[data-stop="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })
      )
    }
  }, [])

  if (state.status === "loading") {
    return (
      <div className="grid gap-4 md:grid-cols-[360px_1fr]">
        <div className="order-2 grid content-start gap-2 md:order-1">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
        <Skeleton className="order-1 h-80 rounded-2xl sm:h-[29rem] md:order-2" />
      </div>
    )
  }
  if (state.status === "error") {
    return (
      <div className="text-muted-foreground flex h-44 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-4 text-center text-sm">
        <p>{state.error}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setState({ status: "loading" })
            setReloadKey((k) => k + 1)
          }}
        >
          Try again
        </Button>
      </div>
    )
  }

  const { day } = state
  const { summary, timeline, stops, stopSummary } = day
  const isToday = date === localToday()
  const tripLabel = new Map(day.trips.map((t) => [t.id, t.tripNumber || String(t.id)]))
  const shownStops = stops.filter(FILTERS[filter].test)
  const onTimePct = stopSummary.timed ? Math.round((stopSummary.onTime / stopSummary.timed) * 100) : null
  const focused = selected != null || selectedStop != null
  // A day with GPS but no trips opens on the timeline.
  const activePanel = panel === "stops" && stops.length === 0 && timeline.length > 0 ? "timeline" : panel

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <ProgressStat
          icon={<CheckCircle2 className="size-4" />}
          label="Stops completed"
          done={stopSummary.done}
          total={stopSummary.total}
          color={STOP_COLORS.done}
        />
        <ProgressStat
          icon={<ArrowUpFromLine className="size-4" />}
          label="Pickups"
          done={stopSummary.pickups.done}
          total={stopSummary.pickups.total}
          color="#2563eb"
        />
        <ProgressStat
          icon={<ArrowDownToLine className="size-4" />}
          label="Drop-offs"
          done={stopSummary.drops.done}
          total={stopSummary.drops.total}
          color="#7c3aed"
        />
        <ProgressStat
          icon={<Timer className="size-4" />}
          label="On time"
          done={stopSummary.onTime}
          total={stopSummary.timed}
          color={onTimePct != null && onTimePct < 80 ? STOP_COLORS.late : STOP_COLORS.done}
          suffix={onTimePct != null ? `${onTimePct}%` : "—"}
        />
      </div>
      <dl className="grid grid-cols-3 gap-2 lg:grid-cols-6">
        <Stat label="First seen" value={summary.firstAt ? formatTime(summary.firstAt) : "—"} />
        <Stat label="Last seen" value={summary.lastAt ? formatTime(summary.lastAt) : "—"} />
        <Stat label="Distance" value={`${(summary.km * 0.621371).toFixed(1)} mi`} hint={`${summary.km.toFixed(1)} km`} />
        <Stat label="Driving" value={duration(summary.drivingMinutes)} />
        <Stat label="Stopped" value={duration(summary.stoppedMinutes)} hint={`${summary.stops}×`} />
        <Stat label="On break" value={duration(summary.breakMinutes)} />
      </dl>

      {!day.historyAvailable ? (
        <Notice>
          Only trip breadcrumbs are shown. Movement between trips and breaks appears once the database update
          <code className="mx-1 text-xs">20261212000200_driver_location_history</code> is applied.
        </Notice>
      ) : null}
      {day.failed ? <Notice>Part of this day couldn&apos;t be loaded. Refresh to try again.</Notice> : null}

      <div className="grid gap-4 md:grid-cols-[380px_1fr]">
        <div className="bg-card order-2 flex min-h-0 flex-col overflow-hidden rounded-2xl border md:order-1">
          <div className="flex items-center gap-1 border-b p-1.5">
            <div role="tablist" aria-label="Day panel" className="bg-muted flex flex-1 rounded-lg p-0.5">
              {(
                [
                  ["stops", `Stops (${stops.length})`],
                  ["timeline", `Timeline (${timeline.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activePanel === key}
                  onClick={() => setPanel(key)}
                  className={cn(
                    "flex-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors",
                    activePanel === key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="xs" onClick={reload} disabled={refreshing} aria-label="Refresh the day">
              <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
              {isToday ? formatTime(new Date(state.at).toISOString()) : null}
            </Button>
          </div>

          {activePanel === "stops" ? (
            <>
              <div className="flex flex-wrap gap-1 border-b px-2 py-1.5" aria-label="Filter stops">
                {(Object.keys(FILTERS) as StopFilter[]).map((k) => {
                  const n = stops.filter(FILTERS[k].test).length
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={filter === k}
                      onClick={() => setFilter(k)}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors",
                        filter === k
                          ? "border-primary bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-accent border-border"
                      )}
                    >
                      {FILTERS[k].label} {n}
                    </button>
                  )
                })}
              </div>
              {shownStops.length === 0 ? (
                <Empty
                  title={stops.length ? "No stops match this filter." : "No trips for this driver on this day."}
                  hint={stops.length ? undefined : "Trips assigned to the driver for the date show here as stops."}
                />
              ) : (
                <ol ref={listRef} className="max-h-[34rem] divide-y overflow-y-auto" aria-label="Stops">
                  {shownStops.map((s) => (
                    <li key={s.key} data-stop={s.key}>
                      <StopRow stop={s} active={selectedStop === s.key} onClick={() => selectStop(s.key)} />
                    </li>
                  ))}
                </ol>
              )}
            </>
          ) : timeline.length === 0 ? (
            <Empty
              title="No location was recorded for this driver on this day."
              hint="The driver app reports position every 10 seconds while the driver is online (Start driving)."
            />
          ) : (
            <ol ref={listRef} className="max-h-[36rem] space-y-1.5 overflow-y-auto p-2" aria-label="Day timeline">
              {timeline.map((e, i) => (
                <li key={i} data-entry={i}>
                  <EntryRow entry={e} active={selected === i} tripLabel={tripLabel} onClick={() => select(i)} />
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="order-1 flex flex-col gap-2 md:order-2">
          <div className="surface-elevated relative h-96 overflow-hidden rounded-2xl border border-border/80 sm:h-[38rem]">
            <TrackDayMapInner
              entries={timeline}
              selected={selected}
              stops={stops}
              selectedStop={selectedStop}
              live={isToday ? live : null}
              formatTime={formatTime}
              onSelect={select}
              onSelectStop={selectStop}
            />
            {focused ? (
              <Button
                variant="secondary"
                size="xs"
                className="absolute top-2 left-2 shadow"
                onClick={() => {
                  setSelected(null)
                  setSelectedStop(null)
                }}
              >
                <Route className="size-3.5" /> Show the whole day
              </Button>
            ) : null}
          </div>
          <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-[11px]" aria-label="Map legend">
            <Legend color={DAY_COLORS.trip} label="Driving on a trip" />
            <Legend color={DAY_COLORS.between} label="Between trips" />
            <Legend color={DAY_COLORS.break} label="On break" dashed />
            <LegendShape color={STOP_COLORS.done} square label="Pickup (numbered)" />
            <LegendShape color={STOP_COLORS.done} label="Drop-off" />
            <LegendShape color={STOP_COLORS.done} label="Done" />
            <LegendShape color={STOP_COLORS.late} label="Late" />
            <LegendShape color={STOP_COLORS.arrived} label="Arrived (GPS)" />
            <LegendShape color="#ffffff" outline label="Not reached" />
            <LegendShape color={STOP_COLORS.noShow} label="No-show" />
            <Legend color={DAY_COLORS.between} label="Time pins · S / E first & last position" dot />
            {isToday && live ? <Legend color={DAY_COLORS.live} label="Driver now" dot /> : null}
          </ul>
        </div>
      </div>
    </div>
  )
}

type StopFilter = "all" | "pickups" | "drops" | "pending" | "done" | "late"

const FILTERS: Record<StopFilter, { label: string; test: (s: DayStop) => boolean }> = {
  all: { label: "All", test: () => true },
  pickups: { label: "Pickups", test: (s) => s.kind === "pickup" },
  drops: { label: "Drop-offs", test: (s) => s.kind === "drop" },
  pending: { label: "Remaining", test: (s) => s.status === "pending" || s.status === "arrived" },
  done: { label: "Completed", test: (s) => s.status === "done" || s.status === "noShow" },
  late: { label: "Late", test: (s) => (s.lateMinutes ?? 0) > 0 },
}

function ProgressStat({
  icon,
  label,
  done,
  total,
  color,
  suffix,
}: {
  icon: React.ReactNode
  label: string
  done: number
  total: number
  color: string
  suffix?: string
}) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div className="bg-card rounded-xl border px-3 py-2.5">
      <div className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-semibold tracking-wide uppercase">
        <span style={{ color }}>{icon}</span>
        {label}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="text-lg font-bold tabular-nums">
          {done}
          <span className="text-muted-foreground text-sm font-medium">/{total}</span>
        </span>
        <span className="text-muted-foreground text-xs font-semibold tabular-nums">{suffix ?? `${pct}%`}</span>
      </div>
      <div
        className="bg-muted mt-1.5 h-1.5 overflow-hidden rounded-full"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  )
}

function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="text-muted-foreground m-2 flex h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-center text-sm">
      <MapPin className="size-5" />
      <p>{title}</p>
      {hint ? <p className="text-xs">{hint}</p> : null}
    </div>
  )
}

function StopRow({ stop: s, active, onClick }: { stop: DayStop; active: boolean; onClick: () => void }) {
  const tone = stopTone(s)
  const pending = tone === "pending"
  const chip =
    s.arrivedAt != null
      ? {
          text: formatTime(s.arrivedAt),
          cls:
            (s.lateMinutes ?? 0) > 0
              ? "bg-warning/15 text-warning border-warning/30"
              : "bg-success/15 text-success border-success/30",
        }
      : s.status === "noShow"
        ? { text: "No-show", cls: "bg-destructive/10 text-destructive border-destructive/30" }
        : s.status === "cancelled"
          ? { text: "Cancelled", cls: "bg-muted text-muted-foreground border-border" }
          : null
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors",
        active ? "bg-accent/70" : "hover:bg-accent/40",
        s.status === "cancelled" && "opacity-60"
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center border-2 text-[11px] font-extrabold tabular-nums",
          s.kind === "pickup" ? "rounded-md" : "rounded-full"
        )}
        style={{
          background: STOP_COLORS[tone],
          color: pending ? "#0f172a" : "#fff",
          borderColor: pending ? "#334155" : STOP_COLORS[tone],
        }}
        aria-label={`Stop ${s.seq}, ${s.kind === "pickup" ? "pickup" : "drop-off"}, ${STOP_STATUS_TEXT[s.status]}`}
      >
        {s.seq}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold uppercase">
              {s.address?.line1 ?? (s.kind === "pickup" ? "Pickup" : "Drop-off")}
            </span>
            {s.address?.line2 ? (
              <span className="text-muted-foreground block truncate text-[11px] uppercase">{s.address.line2}</span>
            ) : null}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            {s.scheduledAt ? (
              <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px] tabular-nums">
                <Clock className="size-3" />
                {formatTime(s.scheduledAt)}
              </span>
            ) : null}
            {chip ? (
              <span className={cn("rounded-full border px-1.5 py-px text-[11px] font-bold tabular-nums", chip.cls)}>
                {s.arrivedAt && s.status === "done" ? "✓ " : ""}
                {chip.text}
                {s.arrivedSource === "gps" ? <span className="font-medium opacity-70"> GPS</span> : null}
              </span>
            ) : null}
          </span>
        </span>
        <span className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
          <span
            className={cn(
              "rounded px-1 font-bold",
              s.kind === "pickup" ? "bg-blue-500/10 text-blue-600 dark:text-blue-400" : "bg-violet-500/10 text-violet-600 dark:text-violet-400"
            )}
          >
            {s.kind === "pickup" ? "PICKUP" : "DROP"}
            {s.leg === "return" ? " · RTN" : ""}
          </span>
          {s.passengerName ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <User className="size-3" />
              <span className="truncate">{s.passengerName}</span>
            </span>
          ) : null}
          <span className="tabular-nums">#{s.tripNumber}</span>
          {s.spaceType ? <span className="uppercase">{s.spaceType}</span> : null}
          {(s.lateMinutes ?? 0) > 0 ? <span className="text-warning font-semibold">{s.lateMinutes} min late</span> : null}
        </span>
      </span>
    </button>
  )
}

function LegendShape({ color, label, square, outline }: { color: string; label: string; square?: boolean; outline?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        className={cn("size-3 border", square ? "rounded-[3px]" : "rounded-full")}
        style={{ background: color, borderColor: outline ? "#334155" : color }}
        aria-hidden
      />
      {label}
    </li>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-card rounded-xl border px-3 py-2">
      <dt className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">{label}</dt>
      <dd className="text-base font-semibold tabular-nums">
        {value}
        {hint ? <span className="text-muted-foreground ml-1.5 text-xs font-normal">{hint}</span> : null}
      </dd>
    </div>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-warning/30 bg-warning/10 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm">
      <AlertTriangle className="text-warning mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

function Legend({ color, label, dashed, dot }: { color: string; label: string; dashed?: boolean; dot?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      {dot ? (
        <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden />
      ) : (
        <span className="h-0 w-5 border-t-[3px]" style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }} aria-hidden />
      )}
      {label}
    </li>
  )
}

function EntryRow({
  entry: e,
  active,
  tripLabel,
  onClick,
}: {
  entry: TimelineEntry
  active: boolean
  tripLabel: Map<number, string>
  onClick: () => void
}) {
  let icon: React.ReactNode
  let title: string
  let detail: React.ReactNode = null
  let time: string
  let color: string = DAY_COLORS.stop

  switch (e.kind) {
    case "pull":
      icon = e.pullType === "pullOut" ? <LogOut className="size-4" /> : <LogIn className="size-4" />
      color = e.pullType === "pullOut" ? DAY_COLORS.pullOut : DAY_COLORS.pullIn
      title = e.pullType === "pullOut" ? "Pulled out" : "Pulled in"
      time = formatTime(e.at)
      detail = [e.label, e.vehicle, e.odometer ? `odometer ${e.odometer}` : null].filter(Boolean).join(" · ") || null
      break
    case "drive":
      icon = <Car className="size-4" />
      color = e.onBreak ? DAY_COLORS.break : e.tripId ? DAY_COLORS.trip : DAY_COLORS.between
      title = e.tripId ? `Trip ${tripLabel.get(e.tripId) ?? e.tripId}` : e.onBreak ? "Driving on break" : "Driving"
      time = `${formatTime(e.start)} – ${formatTime(e.end)}`
      detail = `${(e.km * 0.621371).toFixed(1)} mi · ${duration(e.minutes)}`
      break
    case "stop":
      icon = e.onBreak ? <Coffee className="size-4" /> : <MapPin className="size-4" />
      color = e.onBreak ? DAY_COLORS.break : DAY_COLORS.stop
      title = `${e.onBreak ? "Break" : "Stopped"} · ${duration(e.minutes)}`
      time = `${formatTime(e.start)} – ${formatTime(e.end)}`
      detail = e.label ?? `${e.lat.toFixed(5)}, ${e.lon.toFixed(5)}`
      break
    case "gap":
      icon = e.offShift ? <Moon className="size-4" /> : <WifiOff className="size-4" />
      color = e.offShift ? "#64748b" : "#94a3b8"
      title = `${e.offShift ? "Off shift" : "No signal"} · ${duration(e.minutes)}`
      time = `${formatTime(e.start)} – ${formatTime(e.end)}`
      detail = e.offShift
        ? "Not pulled out, so no position was expected."
        : "The app didn't report a position (offline or no GPS)."
      break
  }

  const body = (
    <>
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-full text-white"
        style={{ background: color }}
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold">{title}</span>
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{time}</span>
        </span>
        {detail ? <span className="text-muted-foreground block truncate text-xs">{detail}</span> : null}
      </span>
    </>
  )

  if (e.kind === "gap") {
    return <div className="bg-muted/40 flex items-start gap-3 rounded-xl border border-dashed p-2.5">{body}</div>
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "hover:bg-accent/50 flex w-full items-start gap-3 rounded-xl border p-2.5 text-left transition-colors",
        active ? "bg-accent/65 border-primary/45" : "bg-card/60 border-border/70"
      )}
    >
      {body}
    </button>
  )
}
