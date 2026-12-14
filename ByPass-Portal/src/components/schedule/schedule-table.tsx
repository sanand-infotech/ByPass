"use client"

import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { DriverAssign } from "@/components/trips/driver-assign"
import { CopyAddressButton, TripRowActions } from "@/components/trips/trip-row-actions"
import { ReturnLegLine } from "@/components/trips/return-leg"
import { TripDetailsDialog } from "@/components/trips/trip-details-dialog"
import type { DriverOption } from "@/lib/data/trips"
import type { ScheduleTripItem } from "@/lib/data/schedule"
import {
  formatAddress,
  formatSpaceType,
  formatTimeOrWillCall,
  formatTripType,
  formatTripWay,
  TRIP_STATUS_LABEL,
  tripStatusVariant,
} from "@/lib/format/trip-display"
import { CalendarDays } from "lucide-react"
import { EmptyState } from "@/components/shared/empty-state"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** "Mon, Dec 14" from yyyy-mm-dd, without time-zone drift. */
function shortDate(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—"
  const [y, m, d] = iso.split("-").map(Number)
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`
}

export function ScheduleTable({
  trips,
  drivers,
  canEdit,
  multiDay = false,
  selectedTripId,
  onSelectTrip,
}: {
  trips: ScheduleTripItem[]
  drivers: DriverOption[]
  canEdit: boolean
  /** The view spans several days: show which day each trip runs. */
  multiDay?: boolean
  selectedTripId: number | null
  onSelectTrip: (id: number) => void
}) {
  const [openTripId, setOpenTripId] = useState<number | null>(null)

  if (trips.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        title={multiDay ? "No trips scheduled in this period" : "No trips scheduled for this day"}
        description="Pick another date range or a different driver."
      />
    )
  }

  function openDetails(id: number) {
    onSelectTrip(id)
    setOpenTripId(id)
  }

  return (
    <>
      <div className="surface-elevated bg-card overflow-hidden rounded-2xl border border-border/80">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-10" />
                    <TableHead className="w-10" />
                    {multiDay ? <TableHead>Date</TableHead> : null}
                    <TableHead>Trip #</TableHead>
                    <TableHead>Mileage</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Way</TableHead>
                    <TableHead>Passenger</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>Pick-Up</TableHead>
                    <TableHead>APPT</TableHead>
                    <TableHead>Pickup Address</TableHead>
                    <TableHead>Drop-off Address</TableHead>
                    <TableHead>Funding Source</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Space</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {trips.map((t, i) => (
                    <TableRow
                      key={t.id}
                      className={t.id === selectedTripId ? "bg-accent/50" : undefined}
                    >
                      <TableCell className="text-muted-foreground w-10 text-center text-xs">
                        {i + 1}
                      </TableCell>
                      <TableCell className="w-10">
                        <TripRowActions
                          tripId={t.id}
                          status={t.tripStatus}
                          apptCompleted={t.apptCompleted}
                          hasDriver={!!t.driverId}
                          willCall={t.group === "willCall"}
                        />
                      </TableCell>
                      {multiDay ? (
                        <TableCell className="whitespace-nowrap tabular-nums">{shortDate(t.appointmentDate)}</TableCell>
                      ) : null}
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => openDetails(t.id)}
                          className="font-medium hover:underline"
                        >
                          {t.tripNumber || "—"}
                        </button>
                      </TableCell>
                      <TableCell className="tabular-nums">{t.customerMiles}</TableCell>
                      <TableCell>{formatTripType(t.tripType)}</TableCell>
                      <TableCell>{formatTripWay(t.tripWay)}</TableCell>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => openDetails(t.id)}
                          className="max-w-36 truncate text-left hover:underline"
                        >
                          {t.passengerName ?? "—"}
                        </button>
                      </TableCell>
                      <TableCell className="min-w-40">
                        <DriverAssign
                          tripId={t.id}
                          driverId={t.driverId}
                          driverName={t.driverName}
                          drivers={drivers}
                          canEdit={canEdit && t.tripStatus !== "completed" && t.tripStatus !== "cancelled"}
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatTimeOrWillCall(t.tripTimeOnly)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatTimeOrWillCall(t.appointmentTimeOnly)}
                      </TableCell>
                      <TableCell className="max-w-48">
                        <div className="flex items-center gap-1">
                          <span className="truncate">{formatAddress(t.pickUpAddress)}</span>
                          {t.pickUpAddress ? (
                            <CopyAddressButton
                              label="pickup address"
                              address={`${t.pickUpAddress.street}, ${t.pickUpAddress.city}, ${t.pickUpAddress.state} ${t.pickUpAddress.zipcode}`}
                            />
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-48">
                        <div className="flex items-center gap-1">
                          <span className="truncate">{formatAddress(t.dropOffAddress)}</span>
                          {t.dropOffAddress ? (
                            <CopyAddressButton
                              label="drop-off address"
                              address={`${t.dropOffAddress.street}, ${t.dropOffAddress.city}, ${t.dropOffAddress.state} ${t.dropOffAddress.zipcode}`}
                            />
                          ) : null}
                        </div>
                        <ReturnLegLine
                          tripType={t.tripType}
                          home={t.pickUpAddress}
                          destination={t.dropOffAddress}
                          returnTime={t.returnTripTimeOnly}
                        />
                      </TableCell>
                      <TableCell className="max-w-32 truncate">{t.fundingSourceName ?? "NA"}</TableCell>
                      <TableCell>
                        <Badge variant={tripStatusVariant(t.tripStatus)}>
                          {t.tripStatus ? TRIP_STATUS_LABEL[t.tripStatus] : "—"}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatSpaceType(t.spaceType)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <TripDetailsDialog
              tripId={openTripId}
              open={openTripId != null}
              onOpenChange={(open) => !open && setOpenTripId(null)}
              drivers={drivers}
              canEdit={canEdit}
            />
          </>
          )
}
