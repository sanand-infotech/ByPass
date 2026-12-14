import Link from "next/link"
import { Clock, UserX } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import type { NextPickup } from "@/lib/data/dashboard"

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  started: "Started",
  pickedUp: "Picked up",
  dropping: "Dropping off",
}

function formatTime(time: string | null) {
  if (!time) return "—"
  const [h, m] = time.split(":")
  const hour = Number(h)
  const period = hour >= 12 ? "PM" : "AM"
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  return `${hour12}:${m} ${period}`
}

/** Today's upcoming and active pickups, one row each, linking to the trip. */
export function PickupList({ pickups }: { pickups: NextPickup[] }) {
  if (pickups.length === 0) {
    return (
      <div className="text-muted-foreground flex min-h-20 items-center justify-center rounded-xl border border-dashed text-sm">
        No upcoming pickups for today.
      </div>
    )
  }
  return (
    <ul className="divide-border/70 divide-y">
      {pickups.map((p) => (
        <li key={p.tripId}>
          <Link
            href={`/trips?range=today&trip=${p.tripId}`}
            className="hover:bg-muted/50 -mx-2 flex min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 transition-colors"
          >
            <span className="bg-muted/80 text-foreground flex w-[4.75rem] shrink-0 items-center justify-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold whitespace-nowrap tabular-nums">
              <Clock className="text-muted-foreground size-3 shrink-0" aria-hidden />
              {formatTime(p.time)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{p.passengerName}</span>
              <span className="text-muted-foreground block truncate text-xs">
                {p.destinationName || "No destination on file"}
                {p.driverName ? <span className="sm:hidden"> · {p.driverName}</span> : null}
              </span>
            </span>
            {p.driverName ? (
              <span className="text-muted-foreground hidden max-w-32 truncate text-xs font-medium sm:block">
                {p.driverName}
              </span>
            ) : (
              <Badge variant="outline" className="border-warning/30 bg-warning/10 text-warning shrink-0">
                <UserX className="size-3" aria-hidden />
                <span className="hidden sm:inline">Unassigned</span>
                <span className="sr-only sm:hidden">Unassigned</span>
              </Badge>
            )}
            {p.status ? (
              <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex">
                {STATUS_LABEL[p.status] ?? p.status}
              </Badge>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  )
}
