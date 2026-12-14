import { Badge } from "@/components/ui/badge"
import { ReturnLegLine } from "@/components/trips/return-leg"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { TripDetailsRow, TripDetailsScope } from "@/components/trips/trip-details-scope"
import type { TripHistoryItem } from "@/lib/data/trip-history"
import {
  formatAddress,
  formatDateTimeOrNA,
  formatTripType,
  formatTripWay,
  TRIP_STATUS_LABEL,
  tripStatusVariant,
} from "@/lib/format/trip-display"
import { History } from "lucide-react"
import { EmptyState } from "@/components/shared/empty-state"

export function TripHistoryTable({ trips }: { trips: TripHistoryItem[] }) {
  if (trips.length === 0) {
    return (
      <EmptyState icon={History} title="No completed trips on this day" description="Completed trips show up here once drivers finish them." />
    )
  }

  return (
    <TripDetailsScope>
      <div className="surface-elevated bg-card overflow-hidden rounded-2xl border border-border/80">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Status</TableHead>
              <TableHead>Passenger</TableHead>
              <TableHead>Driver</TableHead>
              <TableHead>Pick-Up</TableHead>
              <TableHead>Pickup Address</TableHead>
              <TableHead>APPT</TableHead>
              <TableHead>Drop-off Address</TableHead>
              <TableHead>Trip Type</TableHead>
              <TableHead>Trip Way</TableHead>
              <TableHead>Funding Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {trips.map((t) => (
              <TripDetailsRow
                key={t.id}
                tripId={t.id}
                className="hover:bg-accent/50 cursor-pointer"
              >
                <TableCell>
                  <Badge variant={tripStatusVariant(t.tripStatus)}>
                    {t.tripStatus ? TRIP_STATUS_LABEL[t.tripStatus] : "—"}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-40 truncate">{t.passengerName ?? "—"}</TableCell>
                <TableCell className="max-w-40 truncate">{t.driverName ?? ""}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDateTimeOrNA(t.tripDate, t.tripTimeOnly)}
                </TableCell>
                <TableCell className="max-w-56 truncate">{formatAddress(t.pickUpAddress)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDateTimeOrNA(t.appointmentDate, t.appointmentTimeOnly)}
                </TableCell>
                <TableCell className="max-w-56">
                  <span className="block truncate">{formatAddress(t.dropOffAddress)}</span>
                  <ReturnLegLine tripType={t.tripType} home={t.pickUpAddress} destination={t.dropOffAddress} />
                </TableCell>
                <TableCell>{formatTripType(t.tripType)}</TableCell>
                <TableCell>{formatTripWay(t.tripWay)}</TableCell>
                <TableCell className="max-w-36 truncate">{t.fundingSourceName ?? "NA"}</TableCell>
              </TripDetailsRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TripDetailsScope>
  )
}
