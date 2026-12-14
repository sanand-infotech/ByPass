"use client"

import { type ReactNode, useEffect, useMemo, useState, useTransition } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useAppRouter } from "@/hooks/use-app-router"
import { Loader2, RefreshCw } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { DateNav } from "@/components/trips/date-nav"
import type { MapStop } from "@/components/track-record/track-record-map-inner"
import { TrackDayView } from "@/components/track-record/track-day-view"
import type { Crumb, TrackRecordDriver, TrackRecordTrip } from "@/lib/data/track-record"
import type { LatLon } from "@/lib/ola-maps/types"
import {
  formatAddress,
  formatDateTimeOrNA,
  formatTimeOrWillCall,
  TRIP_STATUS_LABEL,
  tripStatusVariant,
} from "@/lib/format/trip-display"

// MapLibre touches `window` at module init — must never run during SSR.
const TrackRecordMapInner = dynamic(
  () => import("@/components/track-record/track-record-map-inner"),
  { ssr: false, loading: () => <Skeleton className="h-full w-full" /> }
)

const NONE = "__none__"

type Mode = "day" | "trips" | "recent"

export function TrackRecordView({
  date,
  view,
  recent,
  drivers,
  selectedDriverId,
  trips,
  selectedTripId,
  points,
  routeFailed,
  stats,
}: {
  date: string
  /** "day" = whole-day track; "trips" = one trip's breadcrumbs. */
  view: "day" | "trips"
  recent: boolean
  drivers: TrackRecordDriver[]
  selectedDriverId: number | null
  trips: TrackRecordTrip[]
  selectedTripId: number | null
  points: Crumb[]
  routeFailed: boolean
  stats: { km: number; mi: number; minutes: number } | null
}) {
  const router = useAppRouter()
  const [isPending, startTransition] = useTransition()

  // Optimistic local state so dropdown/trip selection feels instant instead of waiting for server navigation.
  const propMode: Mode = recent ? "recent" : view
  const [prevProps, setPrevProps] = useState({
    selectedDriverId,
    selectedTripId,
    propMode,
  })
  const [activeDriverId, setActiveDriverId] = useState<number | null>(selectedDriverId)
  const [activeTripId, setActiveTripId] = useState<number | null>(selectedTripId)
  const [mode, setMode] = useState<Mode>(propMode)
  const activeRecent = mode === "recent"

  if (
    prevProps.selectedDriverId !== selectedDriverId ||
    prevProps.selectedTripId !== selectedTripId ||
    prevProps.propMode !== propMode
  ) {
    setPrevProps({ selectedDriverId, selectedTripId, propMode })
    setActiveDriverId(selectedDriverId)
    setActiveTripId(selectedTripId)
    setMode(propMode)
  }

  // Non-blocking client fetch for planned Ola Maps route fallback when breadcrumbs are absent.
  const selectedTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? null,
    [trips, activeTripId]
  )
  const [plannedState, setPlannedState] = useState<{
    tripId: number | null
    points: LatLon[]
    stats: { distanceMiles: number; durationMinutes: number } | null
  }>({ tripId: null, points: [], stats: null })

  useEffect(() => {
    if (
      !selectedTrip ||
      points.length >= 2 ||
      selectedTrip.pickupLat == null ||
      selectedTrip.pickupLon == null ||
      selectedTrip.dropLat == null ||
      selectedTrip.dropLon == null
    ) {
      return
    }

    const tripId = selectedTrip.id
    const controller = new AbortController()
    const qs = new URLSearchParams({
      originLat: String(selectedTrip.pickupLat),
      originLon: String(selectedTrip.pickupLon),
      destLat: String(selectedTrip.dropLat),
      destLon: String(selectedTrip.dropLon),
    })

    void fetch(`/api/maps/directions?${qs.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (controller.signal.aborted || !payload?.data) return
        setPlannedState({
          tripId,
          points: Array.isArray(payload.data.points) ? payload.data.points : [],
          stats: {
            distanceMiles: Number(payload.data.distanceMiles ?? 0),
            durationMinutes: Number(payload.data.durationMinutes ?? 0),
          },
        })
      })
      .catch(() => {
        // Planned route fallback is optional.
      })

    return () => controller.abort()
  }, [selectedTrip, points.length])

  const plannedRoute =
    selectedTrip && plannedState.tripId === selectedTrip.id ? plannedState.points : []
  const plannedStats =
    selectedTrip && plannedState.tripId === selectedTrip.id ? plannedState.stats : null

  const driver = drivers.find((d) => d.id === activeDriverId) ?? null
  const selectedIndex = selectedTrip ? trips.indexOf(selectedTrip) : -1

  function go(overrides: {
    driver?: number | null
    trip?: number | null
    mode?: Mode
  }) {
    const nextDriver = overrides.driver !== undefined ? overrides.driver : activeDriverId
    const nextTrip = overrides.trip !== undefined ? overrides.trip : activeTripId
    // Picking a trip means looking at that trip.
    const nextMode = overrides.mode ?? (overrides.trip && mode === "day" ? "trips" : mode)

    if (overrides.driver !== undefined) setActiveDriverId(nextDriver)
    if (overrides.trip !== undefined) setActiveTripId(nextTrip)
    setMode(nextMode)

    const params = new URLSearchParams({ date })
    if (nextDriver) params.set("driver", String(nextDriver))
    if (nextMode === "recent") params.set("recent", "1")
    if (nextMode === "trips") params.set("view", "trips")
    if (nextTrip && nextMode !== "day") params.set("trip", String(nextTrip))

    startTransition(() => {
      router.push(`/track-record?${params.toString()}`)
    })
  }

  const stops = useMemo<MapStop[]>(
    () =>
      trips.flatMap((t, i) =>
        t.pickupLat != null && t.pickupLon != null
          ? [
              {
                id: t.id,
                index: i + 1,
                lat: t.pickupLat,
                lon: t.pickupLon,
                selected: t.id === activeTripId,
              },
            ]
          : []
      ),
    [trips, activeTripId]
  )

  const drop = useMemo<LatLon | null>(
    () =>
      selectedTrip?.dropLat != null && selectedTrip?.dropLon != null
        ? { lat: selectedTrip.dropLat, lon: selectedTrip.dropLon }
        : null,
    [selectedTrip]
  )

  const statusLabel = selectedTrip?.tripStatus
    ? TRIP_STATUS_LABEL[selectedTrip.tripStatus]
    : "—"
  let summary = "Select a trip"
  if (selectedTrip) {
    const base = `Trip ${selectedTrip.tripNumber || "—"} · ${statusLabel}`
    if (routeFailed) summary = `${base} · could not load route data`
    else if (points.length === 0) {
      summary = plannedStats
        ? `${base} · no breadcrumbs · planned route ${plannedStats.distanceMiles.toFixed(1)} mi (~${plannedStats.durationMinutes} min)`
        : `${base} · no breadcrumbs recorded`
    } else {
      summary =
        `${base} · ${points.length} pts · ` +
        `${stats!.km.toFixed(1)} km (${stats!.mi.toFixed(1)} mi) · ${stats!.minutes} min`
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="surface-elevated bg-card flex flex-wrap items-end gap-3 rounded-2xl border border-border/80 p-3.5">
        <div className="grid gap-1.5">
          <Label className="text-muted-foreground text-[11px] font-bold tracking-wider uppercase">
            Driver
          </Label>
          <Select
            value={activeDriverId ? String(activeDriverId) : NONE}
            onValueChange={(v) => {
              if (v === NONE) return
              go({ driver: Number(v), trip: null })
            }}
          >
            <SelectTrigger className="w-64">
              <SelectValue placeholder="Select driver" />
            </SelectTrigger>
            <SelectContent>
              {drivers.map((d) => (
                <SelectItem key={d.id} value={String(d.id)}>
                  {d.name} {d.onBreak ? "(On Break)" : "(Active)"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label className="text-muted-foreground text-[11px] font-bold tracking-wider uppercase">
            Mode
          </Label>
          <div
            role="group"
            aria-label="Track record mode"
            className="bg-muted/80 border-border/60 inline-flex items-center rounded-xl border p-0.5"
          >
            {(
              [
                ["day", "Whole day"],
                ["trips", "Trips"],
                ["recent", "Recent 50"],
              ] as const
            ).map(([m, label]) => (
              <Button
                key={m}
                type="button"
                variant={mode === m ? "default" : "ghost"}
                size="sm"
                aria-pressed={mode === m}
                className="h-8 rounded-lg px-3 text-xs"
                onClick={() => mode !== m && go({ mode: m, trip: null })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <DateNav date={date} basePath="/track-record" />
          <Button variant="outline" size="icon-sm" asChild className="h-9 w-9 rounded-xl">
            <Link
              href={`/track-record?${new URLSearchParams({
                date,
                ...(activeDriverId ? { driver: String(activeDriverId) } : {}),
                ...(activeRecent ? { recent: "1" } : {}),
                ...(mode === "trips" ? { view: "trips" } : {}),
              })}`}
              aria-label="Refresh"
            >
              <RefreshCw className="size-4" />
            </Link>
          </Button>
        </div>

        <div className="ml-auto flex items-center gap-2 self-center">
          {isPending ? (
            <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium">
              <Loader2 className="size-3.5 animate-spin" />
              Loading…
            </span>
          ) : null}
          {driver ? (
            <Badge variant={driver.onBreak ? "secondary" : "outline"}>
              {driver.onBreak ? "On Break" : "Active"}
            </Badge>
          ) : null}
        </div>
      </div>

      {mode === "day" ? (
        driver ? (
          <TrackDayView driverId={driver.id} date={date} live={driver.live} />
        ) : (
          <EmptyRail message="No drivers in this organization." />
        )
      ) : (
      <div className="grid gap-4 md:grid-cols-[340px_1fr]">
        <div
          className={`order-2 flex min-h-0 flex-col gap-2 transition-opacity duration-150 md:order-1 ${
            isPending ? "opacity-60" : "opacity-100"
          }`}
        >
          {!driver ? (
            <EmptyRail message="No drivers in this organization." />
          ) : trips.length === 0 ? (
            <EmptyRail
              message={
                activeRecent
                  ? "No recent trips for this driver."
                  : "No trips for this driver on this date."
              }
            >
              {!activeRecent ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => go({ mode: "recent", trip: null })}
                >
                  Show recent 50 trips
                </Button>
              ) : null}
            </EmptyRail>
          ) : (
            <>
              <p className="text-muted-foreground text-xs font-medium">
                {trips.length} stop{trips.length === 1 ? "" : "s"}
                {activeRecent ? " · most recent 50 trips" : ` · ${date}`}
              </p>
              <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                {trips.map((t, i) => {
                  const active = t.id === activeTripId
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => go({ trip: t.id })}
                        className={`hover:bg-accent/50 flex w-full cursor-pointer items-start gap-3 rounded-xl border p-2.5 text-left transition-all ${
                          active
                            ? "bg-accent/65 border-primary/45 shadow-2xs"
                            : "bg-card/60 border-border/70"
                        }`}
                      >
                        <span className="bg-primary/12 text-primary flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold">
                              Trip {t.tripNumber || "—"}
                            </p>
                            <Badge variant={tripStatusVariant(t.tripStatus)} className="shrink-0">
                              {t.tripStatus ? TRIP_STATUS_LABEL[t.tripStatus] : "—"}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground truncate text-xs">
                            {t.passengerName ?? "Passenger"} · {formatAddress(t.pickUpAddress)} →{" "}
                            {formatAddress(t.dropOffAddress)}
                          </p>
                          <p className="text-muted-foreground mt-0.5 text-xs tabular-nums">
                            {activeRecent
                              ? formatDateTimeOrNA(t.legDate, t.legTime)
                              : formatTimeOrWillCall(t.legTime)}
                            {t.id === selectedTripId && points.length > 0
                              ? ` · ${points.length} pts`
                              : ""}
                          </p>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>

        <div className="order-1 flex flex-col gap-2 md:order-2">
          <div className="surface-elevated h-80 overflow-hidden rounded-2xl border border-border/80 sm:h-[29rem]">
            <TrackRecordMapInner
              stops={stops}
              drop={drop}
              route={points}
              plannedRoute={plannedRoute}
              live={driver?.live ?? null}
              onSelectTrip={(id) => go({ trip: id })}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            {selectedIndex >= 0 ? `Stop ${selectedIndex + 1} of ${trips.length} · ` : ""}
            {summary}
          </p>
          <p className="text-muted-foreground/80 text-[11px]">
            Legend: green line = recorded GPS · dashed violet = planned route · numbered green pins = pickups · red D = drop-off · blue dot = driver position.
          </p>
        </div>
      </div>
      )}
    </div>
  )
}

function EmptyRail({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="text-muted-foreground flex h-44 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-4 text-center text-sm">
      <p>{message}</p>
      {children}
    </div>
  )
}
