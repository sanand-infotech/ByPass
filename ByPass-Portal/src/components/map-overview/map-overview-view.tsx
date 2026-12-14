"use client"

import { useEffect, useMemo, useState } from "react"
import dynamic from "next/dynamic"
import { useAppRouter } from "@/hooks/use-app-router"
import { Car, CheckCircle2, Coffee, MapPinned, RefreshCw, Users } from "lucide-react"

import type { OlaMapMarker } from "@/components/maps/ola-map"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { DriverMapStatus, MapOverviewDriver } from "@/lib/data/map-overview"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { PageHeader } from "@/components/shared/page-header"

const OlaMap = dynamic(
  () => import("@/components/maps/ola-map").then((m) => m.OlaMap),
  { ssr: false, loading: () => <Skeleton className="h-full w-full" /> }
)

type FilterValue = "all" | DriverMapStatus

const STATUS_STYLE: Record<
  DriverMapStatus,
  { label: string; color: string; svg: string }
> = {
  available: {
    label: "Available",
    color: "#16a34a",
    svg: `<path d="M20 6 9 17l-5-5" stroke="white" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  onroute: {
    label: "On Route",
    color: "#2563eb",
    svg: `<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" stroke="white" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="17" r="2" stroke="white" stroke-width="2" fill="none"/><circle cx="17" cy="17" r="2" stroke="white" stroke-width="2" fill="none"/>`,
  },
  onbreak: {
    label: "On Break",
    color: "#d97706",
    svg: `<path d="M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" stroke="white" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  other: {
    label: "Other",
    color: "#6d3aa6",
    svg: `<circle cx="12" cy="8" r="4" stroke="white" stroke-width="2" fill="none"/><path d="M20 21a8 8 0 1 0-16 0" stroke="white" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  },
}

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

function driverMarkerHtml(status: DriverMapStatus) {
  const cfg = STATUS_STYLE[status]
  return `<div style="
    width:32px;height:32px;border-radius:9999px;background:${cfg.color};
    border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.45);
    display:flex;align-items:center;justify-content:center;
  "><svg viewBox="0 0 24 24" width="16" height="16">${cfg.svg}</svg></div>`
}

function driverPopupHtml(d: MapOverviewDriver) {
  const speedText = d.speed != null && Number.isFinite(d.speed) ? `${Math.round(d.speed)} mph` : "—"
  return `<div style="font-family:Mulish,sans-serif;font-size:12px;line-height:1.45;color:#111827;min-width:190px;">
    <div style="font-weight:700;font-size:13px;margin-bottom:6px;">${escapeHtml(d.name)}</div>
    <div><strong>Status:</strong> ${STATUS_STYLE[d.status].label}</div>
    <div><strong>On Break:</strong> ${d.onBreak ? "Yes" : "No"}</div>
    <div><strong>Speed:</strong> ${speedText}</div>
    <div><strong>Last Event:</strong> ${escapeHtml(d.lastEvent || "—")}</div>
    <div><strong>Next Event:</strong> ${escapeHtml(d.nextEvent || "—")}</div>
    <div style="margin-top:6px;"><a href="/track-record?driver=${d.id}" style="color:#6d3aa6;font-weight:700;text-decoration:underline;">Open Track Record →</a></div>
  </div>`
}

export function MapOverviewView({
  orgId,
  initialDrivers,
}: {
  orgId: number
  initialDrivers: MapOverviewDriver[]
}) {
  const router = useAppRouter()
  const [realtimePatches, setRealtimePatches] = useState<
    Record<
      number,
      {
        isInactive?: boolean
        onBreak?: boolean
        lastEvent?: string | null
        nextEvent?: string | null
        speed?: number | null
        lat?: number
        lon?: number
        status?: DriverMapStatus
      }
    >
  >({})
  const [filter, setFilter] = useState<FilterValue>("all")
  const [refreshing, setRefreshing] = useState(false)
  const [fitVersion, setFitVersion] = useState(0)

  const drivers = useMemo(() => {
    return initialDrivers
      .filter((d) => !realtimePatches[d.id]?.isInactive)
      .map((d) => {
        const patch = realtimePatches[d.id]
        if (!patch) return d
        return {
          ...d,
          onBreak: patch.onBreak ?? d.onBreak,
          lastEvent: patch.lastEvent ?? d.lastEvent,
          nextEvent: patch.nextEvent ?? d.nextEvent,
          speed: patch.speed ?? d.speed,
          lat: patch.lat ?? d.lat,
          lon: patch.lon ?? d.lon,
          status: patch.status ?? d.status,
        }
      })
  }, [initialDrivers, realtimePatches])

  // Subscribe to realtime driver updates (updates markers without yanking camera).
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel(`map-overview-drivers-${orgId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "drivers",
          filter: `org_id=eq.${orgId}`,
        },
        (payload) => {
          const row = payload.new as {
            id?: number
            on_break?: boolean | null
            last_event?: string | null
            next_event?: string | null
            last_location?: string | null
            speed?: number | null
            is_inactive?: boolean | null
          } | null
          if (!row?.id) return
          const driverId = row.id
          if (row.is_inactive) {
            setRealtimePatches((prev) => ({
              ...prev,
              [driverId]: { isInactive: true },
            }))
            return
          }
          const parts = (row.last_location ?? "").split(",")
          const lat = Number(parts[0])
          const lon = Number(parts[1])
          const validCoord =
            Number.isFinite(lat) &&
            Number.isFinite(lon) &&
            !(lat === 0 && lon === 0) &&
            Math.abs(lat) <= 90 &&
            Math.abs(lon) <= 180
          const onBreak = !!row.on_break
          const evt = (row.last_event ?? "").toLowerCase()
          const status: DriverMapStatus = onBreak
            ? "onbreak"
            : evt.includes("available") ||
                evt.includes("waiting") ||
                evt.includes("idle") ||
                evt.includes("ready")
              ? "available"
              : evt.includes("en route") ||
                  evt.includes("driving") ||
                  evt.includes("pickup") ||
                  evt.includes("drop") ||
                  evt.includes("trip")
                ? "onroute"
                : "other"
          setRealtimePatches((prev) => ({
            ...prev,
            [driverId]: {
              onBreak,
              lastEvent: row.last_event ?? undefined,
              nextEvent: row.next_event ?? undefined,
              speed: row.speed ?? undefined,
              ...(validCoord ? { lat, lon } : {}),
              status,
            },
          }))
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [orgId])

  const counts = useMemo(() => {
    return {
      all: drivers.length,
      available: drivers.filter((d) => d.status === "available").length,
      onroute: drivers.filter((d) => d.status === "onroute").length,
      onbreak: drivers.filter((d) => d.status === "onbreak").length,
    }
  }, [drivers])

  const visibleDrivers = useMemo(
    () =>
      drivers.filter(
        (d) =>
          (filter === "all" || d.status === filter) &&
          d.lat != null &&
          d.lon != null
      ),
    [drivers, filter]
  )

  const markers = useMemo<OlaMapMarker[]>(
    () =>
      visibleDrivers.map((d) => ({
        id: d.id,
        lat: d.lat as number,
        lon: d.lon as number,
        width: 32,
        height: 32,
        html: driverMarkerHtml(d.status),
        popupHtml: driverPopupHtml(d),
      })),
    [visibleDrivers]
  )

  const fitPoints = useMemo(
    () => visibleDrivers.map((d) => ({ lat: d.lat as number, lon: d.lon as number })),
    [visibleDrivers]
  )

  function handleSelectFilter(next: FilterValue) {
    setFilter(next)
    setFitVersion((v) => v + 1)
  }

  function handleRefresh() {
    setRefreshing(true)
    setRealtimePatches({})
    router.refresh()
    setFitVersion((v) => v + 1)
    setTimeout(() => setRefreshing(false), 500)
  }

  const statCards: Array<{
    key: FilterValue
    label: string
    count: number
    icon: typeof Users
    accent: string
  }> = [
    {
      key: "all",
      label: "All Drivers",
      count: counts.all,
      icon: Users,
      accent: "text-primary bg-primary/10 border-primary/30",
    },
    {
      key: "available",
      label: "Available",
      count: counts.available,
      icon: CheckCircle2,
      accent: "text-success bg-success/10 border-success/30",
    },
    {
      key: "onroute",
      label: "On Route",
      count: counts.onroute,
      icon: Car,
      accent: "text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/30",
    },
    {
      key: "onbreak",
      label: "On Break",
      count: counts.onbreak,
      icon: Coffee,
      accent: "text-warning bg-warning/10 border-warning/30",
    },
  ]

  return (
    <div className="flex flex-1 flex-col gap-5">
      <PageHeader
        icon={MapPinned}
        eyebrow="Dispatch"
        title="Map Overview"
        description={
          <>
            Live fleet positions · {visibleDrivers.length} driver{visibleDrivers.length === 1 ? "" : "s"} sharing GPS
          </>
        }
        actions={
          <Button variant="outline" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const active = filter === card.key
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => handleSelectFilter(card.key)}
              className={cn(
                "surface-elevated bg-card flex cursor-pointer items-center justify-between rounded-2xl border p-4 text-left transition-all duration-150",
                active
                  ? "border-primary/60 ring-primary/20 ring-2"
                  : "border-border/80 hover:border-foreground/20 hover:-translate-y-0.5"
              )}
            >
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    "flex size-10 items-center justify-center rounded-lg border",
                    card.accent
                  )}
                >
                  <card.icon className="size-5" />
                </span>
                <div>
                  <p className="text-muted-foreground text-xs font-semibold uppercase">
                    {card.label}
                  </p>
                  <p className="text-2xl font-bold tabular-nums">{card.count}</p>
                </div>
              </div>
              {active ? <Badge variant="secondary">Active</Badge> : null}
            </button>
          )
        })}
      </div>

      <div className="surface-elevated bg-card relative min-h-[28rem] flex-1 overflow-hidden rounded-2xl border border-border/80">
        <OlaMap
          markers={markers}
          fitPoints={fitPoints}
          fitKey={`${filter}-${fitVersion}`}
        />

        <div className="bg-card/95 border-border/80 absolute top-3 right-3 z-10 hidden rounded-xl border p-3 shadow-md backdrop-blur sm:block">
          <p className="mb-2 text-xs font-bold tracking-wider uppercase">Driver Status</p>
          <div className="grid gap-1.5 text-xs">
            {(Object.keys(STATUS_STYLE) as DriverMapStatus[]).map((key) => (
              <div key={key} className="flex items-center gap-2">
                <span
                  className="size-2.5 rounded-full border border-white/80"
                  style={{ backgroundColor: STATUS_STYLE[key].color }}
                />
                <span>{STATUS_STYLE[key].label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
