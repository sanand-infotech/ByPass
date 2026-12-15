"use client"

import { useMemo, useState, useTransition } from "react"
import dynamic from "next/dynamic"
import { usePathname, useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import { Clock, Loader2, MapPin } from "lucide-react"

import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { AutoAssignButton } from "@/components/schedule/auto-assign-dialog"
import { ScheduleTable } from "@/components/schedule/schedule-table"
import { StatusGroups } from "@/components/schedule/status-groups"
import { STATUS_GROUPS, type StatusGroup } from "@/lib/dispatch/metrics"
import { useShortcut } from "@/hooks/use-shortcut"
import type { DriverOption } from "@/lib/data/trips"
import type { DriverPullInfo, ScheduleTripItem } from "@/lib/data/schedule"
import { formatAddress, formatTimeOrWillCall } from "@/lib/format/trip-display"

// MapLibre touches `window` at module init — must never run during SSR.
const ScheduleMapInner = dynamic(() => import("@/components/schedule/schedule-map-inner"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
})

const NONE = "__none__"

export function ScheduleView({
  trips,
  drivers,
  canEdit,
  multiDay,
  date,
  selectedDriverId,
  showCancelled,
  pullInfo,
}: {
  trips: ScheduleTripItem[]
  drivers: DriverOption[]
  canEdit: boolean
  multiDay: boolean
  /** yyyy-mm-dd when a single day is shown (enables Auto-assign). */
  date?: string
  selectedDriverId?: number
  showCancelled: boolean
  pullInfo: DriverPullInfo | null
}) {
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null)
  const [group, setGroup] = useState<StatusGroup | null>(null)

  const groups = useMemo(() => {
    const shown = showCancelled ? STATUS_GROUPS : STATUS_GROUPS.filter((g) => g !== "cancelled")
    return shown.map((g) => {
      const inGroup = trips.filter((t) => t.group === g)
      return { group: g, count: inGroup.length, revenue: Math.round(inGroup.reduce((s, t) => s + t.estRevenue, 0) * 100) / 100 }
    })
  }, [trips, showCancelled])
  const totalRevenue = useMemo(() => Math.round(trips.reduce((s, t) => s + t.estRevenue, 0) * 100) / 100, [trips])
  // 0 = all trips, 1-6 = the groups in chip order.
  useShortcut("status-group", ({ index }) => {
    if (index === 0) return setGroup(null)
    const g = groups[index - 1]
    if (!g) return false
    setGroup((cur) => (cur === g.group ? null : g.group))
    setSelectedTripId(null)
  })
  const shownTrips = useMemo(() => (group ? trips.filter((t) => t.group === group) : trips), [trips, group])

  const [prevProps, setPrevProps] = useState({ selectedDriverId, showCancelled })
  const [activeDriverId, setActiveDriverId] = useState<number | undefined>(selectedDriverId)
  const [activeCancelled, setActiveCancelled] = useState(showCancelled)

  if (
    prevProps.selectedDriverId !== selectedDriverId ||
    prevProps.showCancelled !== showCancelled
  ) {
    setPrevProps({ selectedDriverId, showCancelled })
    setActiveDriverId(selectedDriverId)
    setActiveCancelled(showCancelled)
  }

  function update(overrides: { driver?: number | undefined; cancelled?: boolean }) {
    const nextDriver = overrides.driver !== undefined || "driver" in overrides
      ? overrides.driver
      : activeDriverId
    const nextCancelled =
      overrides.cancelled !== undefined ? overrides.cancelled : activeCancelled

    if ("driver" in overrides) setActiveDriverId(nextDriver)
    if (overrides.cancelled !== undefined) setActiveCancelled(nextCancelled)
    if (!nextCancelled && group === "cancelled") setGroup(null)

    // Keep the chosen date range (?range= / ?from=&to= / ?date=); only the filters change.
    const params = new URLSearchParams(searchParams.toString())
    params.delete("driver")
    params.delete("cancelled")
    if (nextDriver) params.set("driver", String(nextDriver))
    if (nextCancelled) params.set("cancelled", "1")

    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`)
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="surface-elevated bg-card flex flex-wrap items-end gap-4 rounded-2xl border border-border/80 p-3.5">
        <div className="grid gap-1.5">
          <Label className="text-muted-foreground text-[11px] font-bold tracking-wider uppercase">
            Driver
          </Label>
          <Select
            value={activeDriverId ? String(activeDriverId) : NONE}
            onValueChange={(v) => update({ driver: v === NONE ? undefined : Number(v) })}
          >
            <SelectTrigger className="w-60">
              <SelectValue placeholder="All drivers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>All drivers</SelectItem>
              {drivers.map((d) => (
                <SelectItem key={d.id} value={String(d.id)}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex h-9 items-center gap-2">
          <Switch
            id="show-cancelled"
            checked={activeCancelled}
            onCheckedChange={(checked) => update({ cancelled: checked })}
          />
          <Label htmlFor="show-cancelled" className="cursor-pointer text-sm">
            Show Cancelled
          </Label>
        </div>

        <div className="ml-auto flex h-9 items-center gap-3">
          {isPending ? (
            <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium">
              <Loader2 className="size-3.5 animate-spin" />
              Updating…
            </span>
          ) : null}
          {canEdit && !multiDay && date ? (
            <AutoAssignButton
              date={date}
              unassignedCount={trips.filter((t) => t.group === "unassigned").length}
              trips={trips}
            />
          ) : null}
        </div>
      </div>

      {pullInfo ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {pullInfo.pullOutTime ? (
            <div className="surface-elevated bg-card flex items-center gap-3 rounded-2xl border border-border/80 p-3.5">
              <span className="bg-primary/12 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
                <Clock className="size-4.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  Pull Out · {formatTimeOrWillCall(`${pullInfo.pullOutTime}:00`)}
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  {formatAddress(pullInfo.address)}
                </p>
              </div>
            </div>
          ) : null}
          {pullInfo.pullInTime ? (
            <div className="surface-elevated bg-card flex items-center gap-3 rounded-2xl border border-border/80 p-3.5">
              <span className="bg-primary/12 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
                <MapPin className="size-4.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  Pull In · {formatTimeOrWillCall(`${pullInfo.pullInTime}:00`)}
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  {formatAddress(pullInfo.address)}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <StatusGroups
        groups={groups}
        total={trips.length}
        totalRevenue={totalRevenue}
        active={group}
        onChange={(g) => {
          setGroup(g)
          setSelectedTripId(null)
        }}
      />

      <div className="surface-elevated h-80 overflow-hidden rounded-2xl border border-border/80 sm:h-96">
        <ScheduleMapInner
          trips={shownTrips}
          selectedTripId={selectedTripId}
          onSelectTrip={setSelectedTripId}
        />
      </div>

      <div className={isPending ? "opacity-65 transition-opacity" : ""}>
        <ScheduleTable
          trips={shownTrips}
          drivers={drivers}
          canEdit={canEdit}
          multiDay={multiDay}
          selectedTripId={selectedTripId}
          onSelectTrip={setSelectedTripId}
        />
      </div>
    </div>
  )
}
