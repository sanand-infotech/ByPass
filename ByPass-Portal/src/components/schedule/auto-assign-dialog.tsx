"use client"

import { useMemo, useState, useTransition } from "react"
import { Loader2, TriangleAlert, Wand2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAppRouter } from "@/hooks/use-app-router"
import { applyAutoAssign, previewAutoAssign, type AutoAssignPreview } from "@/lib/actions/auto-assign"
import { guardAction } from "@/lib/client/guard-action"
import { RELAXED_PASS } from "@/lib/dispatch/auto-assign"
import type { ScheduleTripItem } from "@/lib/data/schedule"
import type { SpaceType } from "@/lib/supabase/database.types"
import { formatSpaceType, formatTimeOrWillCall } from "@/lib/format/trip-display"
import { KM_PER_MILE, type DistanceUnit } from "@/lib/metrics/units"

/** "25 mph" / "40 km/h": speeds are stored in mph and shown in the org's distance unit. */
function speedLabel(speedMph: number, unit: DistanceUnit): string {
  return unit === "km" ? `${Math.round(speedMph * KM_PER_MILE)} km/h` : `${Math.round(speedMph)} mph`
}

type Preview = Extract<AutoAssignPreview, { ok: true }>

/**
 * "Auto-assign" on the Schedule: proposes a driver for every unassigned trip
 * of the day, lets the dispatcher untick rows, then assigns the rest.
 */
export function AutoAssignButton({
  date,
  unassignedCount,
  trips,
}: {
  /** yyyy-mm-dd of the day shown. */
  date: string
  unassignedCount: number
  /** The day's trips on the page, for passenger names. */
  trips: ScheduleTripItem[]
}) {
  const router = useAppRouter()
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  /** Drivers picked by hand for trips the plan left unassigned: trip id → driver id. */
  const [manual, setManual] = useState<Map<number, number>>(new Map())
  const [loading, startLoading] = useTransition()
  const [applying, startApplying] = useTransition()

  const passengerById = useMemo(() => new Map(trips.map((t) => [t.id, t.passengerName])), [trips])
  const infoById = useMemo(() => new Map((preview?.trips ?? []).map((t) => [t.id, t])), [preview])

  function load() {
    setPreview(null)
    setError(null)
    startLoading(async () => {
      const res = await guardAction(previewAutoAssign(date))
      if (!res.ok) {
        setError(res.error)
        return
      }
      setPreview(res)
      setManual(new Map())
      // Rows the dispatcher should check first (vehicle capability not recorded) start unticked.
      setSelected(new Set(res.assignments.filter((a) => !a.needsReview).map((a) => a.tripId)))
    })
  }

  function onOpenChange(next: boolean) {
    if (applying) return
    setOpen(next)
    if (next) load()
  }

  function toggle(tripId: number, on: boolean) {
    setSelected((cur) => {
      const n = new Set(cur)
      if (on) n.add(tripId)
      else n.delete(tripId)
      return n
    })
  }

  function apply() {
    if (!preview) return
    const chosen = [
      ...preview.assignments.filter((a) => selected.has(a.tripId)).map((a) => ({ tripId: a.tripId, driverId: a.driverId })),
      ...[...manual.entries()].map(([tripId, driverId]) => ({ tripId, driverId })),
    ]
    if (!chosen.length) return
    startApplying(async () => {
      const res = await guardAction(applyAutoAssign(preview.date, chosen))
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const done = res.results.filter((r) => r.ok).length
      const failed = res.results.filter((r) => !r.ok)
      if (done) toast.success(`Assigned ${done} trip${done === 1 ? "" : "s"}`)
      if (failed.length) {
        const label = (id: number) => infoById.get(id)?.tripNumber ?? `#${id}`
        toast.error(
          `${failed.length} trip${failed.length === 1 ? "" : "s"} not assigned`,
          { description: failed.slice(0, 5).map((f) => `${label(f.tripId)}: ${f.error}`).join("\n") }
        )
      }
      setOpen(false)
      router.refresh()
    })
  }

  const all = preview?.assignments ?? []
  const allOn = all.length > 0 && all.every((a) => selected.has(a.tripId))
  const count = all.filter((a) => selected.has(a.tripId)).length + manual.size

  function pickManually(tripId: number, value: string) {
    setManual((cur) => {
      const n = new Map(cur)
      const id = Number(value)
      if (value && Number.isInteger(id) && id > 0) n.set(tripId, id)
      else n.delete(tripId)
      return n
    })
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        onClick={() => onOpenChange(true)}
        disabled={unassignedCount === 0}
        title={unassignedCount === 0 ? "No unassigned trips on this day" : "Propose a driver for each unassigned trip"}
      >
        <Wand2 />
        Auto-assign
      </Button>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Auto-assign drivers</DialogTitle>
            <DialogDescription>
              A driver for each unassigned trip: free at the time, able to reach the pickup from their previous drop-off, and the closest,
              with the lighter day winning a near tie. Untick any row you want to keep for yourself.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="text-muted-foreground flex items-center gap-2 py-8 text-sm">
              <Loader2 className="size-4 animate-spin" />
              Working out the plan…
            </div>
          ) : error ? (
            <div className="flex items-center justify-between gap-3 py-4">
              <p className="text-destructive text-sm">{error}</p>
              <Button type="button" size="sm" variant="outline" onClick={load}>
                Try again
              </Button>
            </div>
          ) : preview ? (
            <div className="grid gap-4">
              {all.length ? (
                <div className="overflow-hidden rounded-xl border border-border/80">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="w-10">
                          <input
                            type="checkbox"
                            aria-label="Select all"
                            className="accent-primary size-4"
                            checked={allOn}
                            onChange={(e) => setSelected(e.target.checked ? new Set(all.map((a) => a.tripId)) : new Set())}
                          />
                        </TableHead>
                        <TableHead>Trip #</TableHead>
                        <TableHead>Pick-Up</TableHead>
                        <TableHead>Space</TableHead>
                        <TableHead>Passenger</TableHead>
                        <TableHead>Driver</TableHead>
                        <TableHead>Why</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {all.map((a) => {
                        const info = infoById.get(a.tripId)
                        return (
                          <TableRow key={a.tripId}>
                            <TableCell className="w-10">
                              <input
                                type="checkbox"
                                aria-label={`Assign ${info?.tripNumber ?? a.tripId}`}
                                className="accent-primary size-4"
                                checked={selected.has(a.tripId)}
                                onChange={(e) => toggle(a.tripId, e.target.checked)}
                              />
                            </TableCell>
                            <TableCell className="font-medium">{info?.tripNumber ?? `#${a.tripId}`}</TableCell>
                            <TableCell className="whitespace-nowrap">
                              {formatTimeOrWillCall(info?.pickupTime ?? null)}
                              {info?.tripType === "round" && info.returnPickupTime ? (
                                <span className="text-muted-foreground block text-xs">
                                  Return {formatTimeOrWillCall(info.returnPickupTime)}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell>{formatSpaceType((info?.spaceType ?? null) as SpaceType | null)}</TableCell>
                            <TableCell className="max-w-36 truncate">{passengerById.get(a.tripId) ?? "—"}</TableCell>
                            <TableCell className="font-medium whitespace-nowrap">{a.driverName}</TableCell>
                            <TableCell className="text-muted-foreground min-w-56 text-xs whitespace-normal">
                              {a.needsReview ? (
                                <Badge variant="outline" className="mr-1 border-amber-500/50 text-amber-600">
                                  <TriangleAlert className="size-3" />
                                  {a.tight ? "Tight" : "Check"}
                                </Badge>
                              ) : null}
                              {a.reason}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">No trip could be matched to a driver.</p>
              )}

              {preview.unassignable.length ? (
                <div className="grid gap-2">
                  <p className="text-sm font-semibold">
                    Left unassigned ({preview.unassignable.length})
                  </p>
                  <p className="text-muted-foreground text-xs">
                    No driver fits these on the estimates, even with tight timing. You know the day better: pick a driver to assign one
                    anyway, or leave it for later.
                  </p>
                  <ul className="grid gap-2 text-sm">
                    {preview.unassignable.map((u) => {
                      const info = infoById.get(u.tripId)
                      const label = info?.tripNumber ?? `#${u.tripId}`
                      return (
                        <li key={u.tripId} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="shrink-0 font-medium">{label}</span>
                          <span className="text-muted-foreground shrink-0">{formatTimeOrWillCall(info?.pickupTime ?? null)}</span>
                          {passengerById.get(u.tripId) ? (
                            <span className="max-w-36 shrink-0 truncate">{passengerById.get(u.tripId)}</span>
                          ) : null}
                          <span className="text-muted-foreground min-w-48 flex-1">{u.reason}</span>
                          <select
                            aria-label={`Driver for ${label}`}
                            className="border-input bg-background/70 h-8 rounded-lg border px-2 text-sm"
                            value={manual.get(u.tripId)?.toString() ?? ""}
                            onChange={(e) => pickManually(u.tripId, e.target.value)}
                            disabled={applying}
                          >
                            <option value="">Leave unassigned</option>
                            {preview.drivers.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null}

              <p className="text-muted-foreground text-xs">
                Assumes {speedLabel(preview.settings.speedMph, preview.settings.distanceUnit)} (straight-line distance × road factor) and {preview.settings.bufferMinutes} min after
                each drop-off; trips that don&apos;t fit get a second try at{" "}
                {speedLabel(preview.settings.speedMph * RELAXED_PASS.speedFactor, preview.settings.distanceUnit)} with no buffer, shown as Tight. A
                round trip&apos;s booked return time is trusted over the estimate.{" "}
                {preview.driverCount} active driver{preview.driverCount === 1 ? "" : "s"} considered. Drivers are notified as usual.
              </p>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={applying}>
              Cancel
            </Button>
            <Button type="button" onClick={apply} disabled={!preview || count === 0 || applying || loading}>
              {applying ? <Loader2 className="animate-spin" /> : null}
              Assign {count} trip{count === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
