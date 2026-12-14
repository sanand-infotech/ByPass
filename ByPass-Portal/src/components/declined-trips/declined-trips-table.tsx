import { UserRound } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { DeclinedTripActions } from "@/components/declined-trips/declined-trip-actions"
import { DriverDetailsButton, DriverDetailsScope } from "@/components/drivers/driver-details-scope"
import type { DeclinedTripItem } from "@/lib/data/declined-trips"
import type { DriverOption } from "@/lib/data/trips"
import {
  formatAddress,
  formatAddressLine2,
  formatSpaceType,
  formatTimeOrWillCall,
  TRIP_STATUS_LABEL,
  tripStatusVariant,
} from "@/lib/format/trip-display"
import { Ban } from "lucide-react"
import { EmptyState } from "@/components/shared/empty-state"

function DriverNameCell({
  name,
  driverId,
}: {
  name: string | null
  driverId: number | null
}) {
  if (!driverId) return <span className="text-muted-foreground">—</span>
  return (
    <div className="flex items-center gap-1.5">
      <span className="truncate">{name ?? "NA"}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <DriverDetailsButton
            driverId={driverId}
            className="text-muted-foreground hover:text-foreground"
          >
            <UserRound className="size-3.5" />
          </DriverDetailsButton>
        </TooltipTrigger>
        <TooltipContent>View driver</TooltipContent>
      </Tooltip>
    </div>
  )
}

export function DeclinedTripsTable({
  items,
  drivers,
  canEdit,
}: {
  items: DeclinedTripItem[]
  drivers: DriverOption[]
  canEdit: boolean
}) {
  if (items.length === 0) {
    return (
      <EmptyState icon={Ban} title="No declined trips in this range" description="Good news: no driver turned down a trip in these dates." />
    )
  }

  return (
    <DriverDetailsScope>
      <div className="surface-elevated bg-card overflow-hidden rounded-2xl border border-border/80">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {canEdit ? <TableHead className="w-10" /> : null}
              <TableHead>Cancelled On</TableHead>
              <TableHead>Reason for Cancelling</TableHead>
              <TableHead>Cancelled By</TableHead>
              <TableHead>Accepted By</TableHead>
              <TableHead>Trip Date</TableHead>
              <TableHead>Trip Time</TableHead>
              <TableHead>Appt Date</TableHead>
              <TableHead>Appt Time</TableHead>
              <TableHead>Pick-Up Address</TableHead>
              <TableHead>Pick-Up Address 2</TableHead>
              <TableHead>Drop-Off Address</TableHead>
              <TableHead>Drop-Off Address 2</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Space Type</TableHead>
              <TableHead>Funding Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((d) => (
              <TableRow key={d.id}>
                {canEdit ? (
                  <TableCell>
                    <DeclinedTripActions
                      declinedTripRowId={d.id}
                      tripId={d.tripId}
                      isResolved={d.isResolved}
                      drivers={drivers}
                    />
                  </TableCell>
                ) : null}
                <TableCell className="whitespace-nowrap">
                  {new Date(d.createdAt).toLocaleString("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: true,
                    month: "short",
                    day: "2-digit",
                    year: "numeric",
                  })}
                </TableCell>
                <TableCell className="max-w-48 truncate">{d.reason || "—"}</TableCell>
                <TableCell>
                  <DriverNameCell
                    name={d.cancelledByDriverName}
                    driverId={d.cancelledByDriverId}
                  />
                </TableCell>
                <TableCell>
                  <DriverNameCell
                    name={d.acceptedByDriverName}
                    driverId={d.acceptedByDriverId}
                  />
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {d.tripDate
                    ? new Date(d.tripDate).toLocaleDateString("en-US", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "NA"}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {d.tripDate ? formatTimeOrWillCall(d.tripTimeOnly) : "NA"}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {d.appointmentDate
                    ? new Date(d.appointmentDate).toLocaleDateString("en-US", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "NA"}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {d.appointmentDate ? formatTimeOrWillCall(d.appointmentTimeOnly) : "NA"}
                </TableCell>
                <TableCell className="max-w-44 truncate">{formatAddress(d.pickUpAddress)}</TableCell>
                <TableCell className="max-w-36 truncate">{formatAddressLine2(d.pickUpAddress)}</TableCell>
                <TableCell className="max-w-44 truncate">{formatAddress(d.dropOffAddress)}</TableCell>
                <TableCell className="max-w-36 truncate">{formatAddressLine2(d.dropOffAddress)}</TableCell>
                <TableCell>
                  <Badge variant={tripStatusVariant(d.tripStatus)}>
                    {d.tripStatus ? TRIP_STATUS_LABEL[d.tripStatus] : "—"}
                  </Badge>
                </TableCell>
                <TableCell>{formatSpaceType(d.spaceType)}</TableCell>
                <TableCell className="max-w-32 truncate">{d.fundingSourceName ?? "NA"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </DriverDetailsScope>
  )
}
