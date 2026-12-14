import { Badge, Empty } from "@/components/ui"
import { shortDate, shortTime, statusLabel, statusTone } from "@/lib/format"
import type { PlatformTrip } from "@/lib/portal"

export function TripsTable({ trips, empty }: { trips: PlatformTrip[]; empty: string }) {
  if (trips.length === 0) return <Empty>{empty}</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted uppercase">
            <th className="py-2 pr-3 font-semibold">Trip</th>
            <th className="py-2 pr-3 font-semibold">When</th>
            <th className="py-2 pr-3 font-semibold">Organisation</th>
            <th className="py-2 pr-3 font-semibold">Passenger</th>
            <th className="py-2 pr-3 font-semibold">Route</th>
            <th className="py-2 pr-3 font-semibold">Driver</th>
            <th className="py-2 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody>
          {trips.map((t) => (
            <tr key={t.id} className="border-b border-line/70 align-top last:border-0">
              <td className="py-2.5 pr-3 font-mono text-xs">{t.tripNumber ?? `#${t.id}`}</td>
              <td className="py-2.5 pr-3 whitespace-nowrap">
                {shortDate(t.date)}
                <span className="block text-xs text-muted">{shortTime(t.time)}{t.tripType === "round" ? " · round trip" : ""}</span>
              </td>
              <td className="py-2.5 pr-3">{t.orgName}</td>
              <td className="py-2.5 pr-3">{t.passenger ?? "—"}</td>
              <td className="max-w-72 py-2.5 pr-3">
                <span className="block truncate" title={t.pickup}>{t.pickup || "—"}</span>
                <span className="block truncate text-xs text-muted" title={t.dropoff}>→ {t.dropoff || "—"}</span>
              </td>
              <td className="py-2.5 pr-3">{t.driver ?? <span className="text-muted">Unassigned</span>}</td>
              <td className="py-2.5"><Badge tone={statusTone(t.status)}>{statusLabel(t.status)}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
