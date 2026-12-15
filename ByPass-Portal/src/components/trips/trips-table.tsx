import Link from "next/link"
import { ArrowDown, CalendarSearch, Repeat, UserRound } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { EmptyState } from "@/components/shared/empty-state"
import { DriverAssign } from "@/components/trips/driver-assign"
import { LocationStatusIcon } from "@/components/trips/location-status-icon"
import { TripDetailsButton, TripDetailsScope } from "@/components/trips/trip-details-scope"
import { CopyAddressButton, TripRowActions } from "@/components/trips/trip-row-actions"
import { statusGroup } from "@/lib/dispatch/metrics"

const isWillCall = (t: { tripStatus: string | null; driverId: number | null; tripType: string | null; apptCompleted: boolean; tripTimeOnly: string | null; returnTripTimeOnly: string | null }) =>
  statusGroup({ status: t.tripStatus, driverId: t.driverId, tripType: t.tripType, apptCompleted: t.apptCompleted, pickupTime: t.tripTimeOnly, returnPickupTime: t.returnTripTimeOnly }) === "willCall"
import type { DriverOption, TripListItem } from "@/lib/data/trips"
import {
  formatAddress,
  formatSpaceType,
  formatTimeOrWillCall,
  formatTripType,
  formatTripWay,
  TRIP_STATUS_LABEL,
  tripStatusVariant,
} from "@/lib/format/trip-display"
import { cn } from "@/lib/utils"
import { ReturnLegLine } from "@/components/trips/return-leg"

function fullAddress(a: TripListItem["pickUpAddress"]) {
  return a ? `${a.street}, ${a.city}, ${a.state} ${a.zipcode}` : ""
}

function shortDate(d: string | null) {
  if (!d) return "No date"
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

function hasCoords(t: TripListItem) {
  return t.pickupLat != null && t.pickupLon != null && (t.pickupLat !== 0 || t.pickupLon !== 0)
}

function Route({ t }: { t: TripListItem }) {
  return (
    <div className="grid max-w-72 gap-0.5 text-sm">
      <div className="flex items-center gap-1.5">
        <span className="bg-success size-1.5 shrink-0 rounded-full" aria-hidden />
        <span className="truncate" title={fullAddress(t.pickUpAddress)}>
          {formatAddress(t.pickUpAddress)}
        </span>
        {t.pickUpAddress ? <CopyAddressButton label="pickup address" address={fullAddress(t.pickUpAddress)} /> : null}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="bg-destructive size-1.5 shrink-0 rounded-full" aria-hidden />
        {t.dropOffAddress?.street?.trim() ? (
          <span className="text-muted-foreground truncate" title={fullAddress(t.dropOffAddress)}>
            {formatAddress(t.dropOffAddress)}
          </span>
        ) : (
          // Older or imported trips can lack a drop-off: say so, and that the trip opens to fix it.
          <span className="text-destructive truncate text-xs font-medium" title="Open the trip and choose Edit trip to add it">
            No drop-off · open trip to add
          </span>
        )}
        {t.dropOffAddress ? <CopyAddressButton label="drop-off address" address={fullAddress(t.dropOffAddress)} /> : null}
      </div>
      <ReturnLegLine tripType={t.tripType} home={t.pickUpAddress} destination={t.dropOffAddress} />
    </div>
  )
}

function Times({ t }: { t: TripListItem }) {
  return (
    <div className="grid gap-0.5 whitespace-nowrap">
      <span className="font-semibold tabular-nums">{formatTimeOrWillCall(t.tripTimeOnly)}</span>
      <span className="text-muted-foreground text-xs tabular-nums">Appt {formatTimeOrWillCall(t.appointmentTimeOnly)}</span>
      {t.tripType === "round" ? (
        <span className="text-primary flex items-center gap-1 text-xs tabular-nums">
          <Repeat className="size-3" aria-hidden /> Return {formatTimeOrWillCall(t.returnTripTimeOnly)}
        </span>
      ) : null}
    </div>
  )
}

export function TripsTable({
  trips,
  drivers,
  canEdit,
  showDate = false,
  openTripId = null,
  emptyTitle = "No trips on this day",
  emptyDescription = "Pick another date, clear the filter, or book a new trip.",
}: {
  trips: TripListItem[]
  drivers: DriverOption[]
  canEdit: boolean
  /** Search results and date ranges span many days, so show each trip's date. */
  showDate?: boolean
  /** Opens this trip's details on load. */
  openTripId?: number | null
  emptyTitle?: string
  emptyDescription?: string
}) {
  if (trips.length === 0) {
    return (
      <TripDetailsScope initialTripId={openTripId} drivers={drivers} canEdit={canEdit}>
        <EmptyState icon={CalendarSearch} title={emptyTitle} description={emptyDescription} />
      </TripDetailsScope>
    )
  }

  return (
    <TripDetailsScope initialTripId={openTripId} drivers={drivers} canEdit={canEdit}>
      <div className="bg-card surface-elevated border-border/80 overflow-hidden rounded-2xl border">
        {/* Desktop / tablet */}
        <div className="hidden lg:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10" />
                <TableHead>Trip</TableHead>
                <TableHead>{showDate ? "Date & time" : "Time"}</TableHead>
                <TableHead>Passenger</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Driver</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden 2xl:table-cell">Funding</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trips.map((t) => {
                const editable = canEdit && t.tripStatus !== "completed" && t.tripStatus !== "cancelled"
                return (
                  <TableRow key={t.id} className="group">
                    <TableCell className="w-10">
                      <TripRowActions tripId={t.id} status={t.tripStatus} apptCompleted={t.apptCompleted} hasDriver={!!t.driverId} willCall={isWillCall(t)} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <LocationStatusIcon verified={t.locationVerifiedByUser} hasCoordinates={hasCoords(t)} />
                        <div className="grid gap-0.5">
                          <TripDetailsButton tripId={t.id} className="hover:text-primary text-left font-semibold transition-colors">
                            {t.tripNumber || `#${t.id}`}
                          </TripDetailsButton>
                          <span className="text-muted-foreground text-xs">
                            {formatTripType(t.tripType)} · {formatTripWay(t.tripWay)} · {formatSpaceType(t.spaceType)}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {showDate ? <span className="mb-0.5 block text-xs font-medium">{shortDate(t.appointmentDate)}</span> : null}
                      <Times t={t} />
                    </TableCell>
                    <TableCell>
                      <TripDetailsButton tripId={t.id} className="hover:text-primary flex max-w-44 items-center gap-1.5 text-left transition-colors">
                        <UserRound className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">{t.passengerName ?? "—"}</span>
                      </TripDetailsButton>
                    </TableCell>
                    <TableCell>
                      <Route t={t} />
                    </TableCell>
                    <TableCell className="min-w-44">
                      <div className="flex items-center gap-1">
                        <div className="min-w-0 flex-1">
                          <DriverAssign tripId={t.id} driverId={t.driverId} driverName={t.driverName} drivers={drivers} canEdit={editable} />
                        </div>
                        {t.driverId ? (
                          <Link
                            href={`/drivers/${t.driverId}`}
                            className="text-muted-foreground hover:text-primary rounded p-1 opacity-60 transition-opacity group-hover:opacity-100"
                            aria-label={`Open ${t.driverName ?? "driver"} profile`}
                            title="Open driver profile"
                          >
                            <UserRound className="size-3.5" />
                          </Link>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="grid justify-items-start gap-1">
                        <Badge variant={tripStatusVariant(t.tripStatus)}>{t.tripStatus ? TRIP_STATUS_LABEL[t.tripStatus] : "—"}</Badge>
                        {t.customerMiles ? <span className="text-muted-foreground text-xs tabular-nums">{t.customerMiles} mi</span> : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden max-w-36 truncate 2xl:table-cell">{t.fundingSourceName ?? "—"}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        {/* Phone */}
        <ul className="divide-y lg:hidden">
          {trips.map((t) => {
            const editable = canEdit && t.tripStatus !== "completed" && t.tripStatus !== "cancelled"
            return (
              <li key={t.id} className="grid gap-2.5 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <TripDetailsButton tripId={t.id} className="text-left font-semibold">
                      {t.tripNumber || `#${t.id}`} · {t.passengerName ?? "—"}
                    </TripDetailsButton>
                    <p className="text-muted-foreground text-xs">
                      {showDate ? `${shortDate(t.appointmentDate)} · ` : ""}
                      {formatTimeOrWillCall(t.tripTimeOnly)} pick-up · Appt {formatTimeOrWillCall(t.appointmentTimeOnly)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Badge variant={tripStatusVariant(t.tripStatus)}>{t.tripStatus ? TRIP_STATUS_LABEL[t.tripStatus] : "—"}</Badge>
                    <TripRowActions tripId={t.id} status={t.tripStatus} apptCompleted={t.apptCompleted} hasDriver={!!t.driverId} willCall={isWillCall(t)} />
                  </div>
                </div>
                <div className="bg-surface-sunken/70 grid gap-1 rounded-lg p-2 text-sm">
                  <span className="flex items-center gap-1.5">
                    <span className="bg-success size-1.5 rounded-full" aria-hidden />
                    <span className="truncate">{formatAddress(t.pickUpAddress)}</span>
                  </span>
                  <ArrowDown className="text-muted-foreground ml-px size-3" aria-hidden />
                  <span className="flex items-center gap-1.5">
                    <span className="bg-destructive size-1.5 rounded-full" aria-hidden />
                    <span className="text-muted-foreground truncate">{formatAddress(t.dropOffAddress)}</span>
                  </span>
                  <ReturnLegLine
                    tripType={t.tripType}
                    home={t.pickUpAddress}
                    destination={t.dropOffAddress}
                    returnTime={t.returnTripTimeOnly}
                  />
                </div>
                <div className={cn("flex items-center gap-2", !t.driverId && "text-destructive")}>
                  <span className="text-muted-foreground text-xs">Driver</span>
                  <div className="min-w-0 flex-1">
                    <DriverAssign tripId={t.id} driverId={t.driverId} driverName={t.driverName} drivers={drivers} canEdit={editable} />
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </TripDetailsScope>
  )
}
