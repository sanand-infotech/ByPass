"use client"

import { Check, Loader2, Navigation, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { PickupPlanResult } from "@/lib/actions/pickup-plan"
import { formatDistance, type DistanceUnit } from "@/lib/metrics/units"
import { cn } from "@/lib/utils"

const SHOWN = 3

/** Who can make the pickup, closest first, with a one-click choice ("Closest driver" pickup times). */
export function ClosestDrivers({
  plan,
  loading,
  driverId,
  onPick,
  formatTime,
  distanceUnit,
}: {
  plan: PickupPlanResult | null
  loading: boolean
  driverId: number | null
  onPick: (driverId: number) => void
  formatTime: (hhmm: string) => string
  distanceUnit: DistanceUnit
}) {
  const box = "bg-surface-sunken/70 grid gap-2 rounded-lg border p-3 text-sm"
  if (loading) {
    return (
      <p className={cn(box, "text-muted-foreground flex items-center text-xs")} role="status">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Checking where your drivers will be…
      </p>
    )
  }
  if (!plan) return <p className={cn(box, "text-muted-foreground text-xs")}>Add the appointment time and both addresses to get the pick-up time and the closest driver.</p>
  if (!plan.ok) return <p className={cn(box, "text-muted-foreground text-xs")}>{plan.error} The pick-up time is an estimate.</p>

  const chosen = driverId == null ? null : (plan.options.find((o) => o.driverId === driverId) ?? null)
  const why = driverId == null || chosen ? null : (plan.unavailable.find((u) => u.driverId === driverId)?.reason ?? "not available that day")
  const top = plan.options.slice(0, SHOWN)
  // The chosen driver stays visible even when others are closer.
  const rows = chosen && !top.includes(chosen) ? [...top.slice(0, SHOWN - 1), chosen] : top

  return (
    <div className={box} role="group" aria-label="Closest drivers">
      <p className="flex items-center gap-1.5 text-xs font-semibold">
        <Navigation className="text-primary size-3.5" aria-hidden /> Closest drivers
      </p>
      {why ? (
        <p className="text-warning flex items-start gap-1.5 text-xs" role="status">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> The chosen driver can&apos;t get the passenger there on time: {why}.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-xs">No driver can get the passenger there on time. Try another appointment time, or assign a driver later.</p>
      ) : (
        <ul className="grid gap-1.5">
          {rows.map((o) => (
            <li key={o.driverId} className={cn("bg-card flex items-center gap-3 rounded-md border px-3 py-2", o === chosen && "border-primary/50")}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{o.name}</p>
                <p className="text-muted-foreground text-xs">
                  {o.miles == null ? "Distance unknown (no location yet)" : `${formatDistance(o.miles, distanceUnit)}${o.minutes == null ? "" : `, ${o.minutes} min`} from ${o.fromLabel}`}
                  {o.pickupTime !== plan.pickupTime ? ` · can pick up at ${formatTime(o.pickupTime)}` : ""}
                  {o.capabilityUnknown ? " · check their vehicle fits this space type" : ""}
                </p>
              </div>
              {o === chosen ? (
                <span className="text-primary flex shrink-0 items-center gap-1 text-xs font-semibold">
                  <Check className="size-3.5" aria-hidden /> Selected
                </span>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={() => onPick(o.driverId)} aria-label={`Choose ${o.name}`}>
                  Choose
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
