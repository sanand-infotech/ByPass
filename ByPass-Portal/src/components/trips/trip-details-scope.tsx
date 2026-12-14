"use client"

import { createContext, useContext, useState } from "react"

import { TableRow } from "@/components/ui/table"
import { TripDetailsDialog } from "@/components/trips/trip-details-dialog"
import type { DriverOption } from "@/lib/data/trips"

const TripDetailsContext = createContext<((id: number) => void) | null>(null)

function useOpenTripDetails() {
  const open = useContext(TripDetailsContext)
  if (!open) {
    throw new Error("TripDetails trigger must be rendered inside <TripDetailsScope>")
  }
  return open
}

/** Opens a trip's details, or null outside a <TripDetailsScope> (for components used in both places). */
export function useTripDetailsOpener() {
  return useContext(TripDetailsContext)
}

export function TripDetailsScope({
  children,
  initialTripId = null,
  drivers,
  canEdit = false,
}: {
  children: React.ReactNode
  /** Opens this trip's details on load (e.g. /trips?trip=123 from Home). */
  initialTripId?: number | null
  drivers?: DriverOption[]
  canEdit?: boolean
}) {
  const [openTripId, setOpenTripId] = useState<number | null>(initialTripId)

  return (
    <TripDetailsContext.Provider value={setOpenTripId}>
      {children}
      <TripDetailsDialog
        tripId={openTripId}
        open={openTripId != null}
        onOpenChange={(open) => {
          if (open) return
          setOpenTripId(null)
          // Drop ?trip= so a refresh doesn't reopen it.
          const url = new URL(window.location.href)
          if (url.searchParams.has("trip")) {
            url.searchParams.delete("trip")
            window.history.replaceState(null, "", url.toString())
          }
        }}
        drivers={drivers}
        canEdit={canEdit}
      />
    </TripDetailsContext.Provider>
  )
}

export function TripDetailsButton({
  tripId,
  onClick,
  ...props
}: React.ComponentProps<"button"> & { tripId: number }) {
  const openTrip = useOpenTripDetails()
  return (
    <button
      type="button"
      {...props}
      onClick={(e) => {
        onClick?.(e)
        openTrip(tripId)
      }}
    />
  )
}

export function TripDetailsRow({
  tripId,
  onClick,
  ...props
}: React.ComponentProps<typeof TableRow> & { tripId: number }) {
  const openTrip = useOpenTripDetails()
  return (
    <TableRow
      {...props}
      onClick={(e) => {
        onClick?.(e)
        openTrip(tripId)
      }}
    />
  )
}
