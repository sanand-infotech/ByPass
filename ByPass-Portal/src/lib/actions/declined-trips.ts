"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { recordTripEvent } from "@/lib/trips/events"

export type ActionResult = { ok: true } | { ok: false; error: string }

/**
 * Ports DeclinedTripsController.assignDriverToDeclinedTripsStatus — fixed to
 * update `trips` by its real id (tripId), not by the trips_cancelled_by_users
 * row id the Flutter app passes as `tripId` (see the comment on
 * DeclinedTripItem.tripId in lib/data/declined-trips.ts). No push
 * notifications (Firebase isn't wired into this app, same gap as the main
 * Trips actions).
 */
export async function resolveDeclinedTripWithDriver(
  declinedTripRowId: number,
  tripId: number,
  driverId: number
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlDispatch(user)) {
    return { ok: false, error: "You don't have permission to manage declined trips." }
  }

  const supabase = await createClient()

  const { error: tripError } = await supabase
    .from("trips")
    .update({ trip_status: "pending", driver_id: driverId })
    .eq("id", tripId)
    .eq("org_id", user.orgId as number)
  if (tripError) return { ok: false, error: tripError.message }
  await recordTripEvent(supabase, {
    orgId: user.orgId as number,
    tripId,
    action: "assigned",
    userId: user.id,
    actorName: user.name,
    changes: [{ field: "driver_id", from: null, to: driverId }],
    note: "Declined trip given to another driver",
  })

  const { error: rowError } = await supabase
    .from("trips_cancelled_by_users")
    .update({ is_resolved: true, accepted_by: driverId })
    .eq("id", declinedTripRowId)
    .eq("org_id", user.orgId as number)
  if (rowError) return { ok: false, error: rowError.message }

  revalidatePath("/declined-trips")
  return { ok: true }
}

/** Ports DeclinedTripsController.cancelDeclinedTripsStatus — same tripId fix. */
export async function cancelDeclinedTrip(
  declinedTripRowId: number,
  tripId: number
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlDispatch(user)) {
    return { ok: false, error: "You don't have permission to manage declined trips." }
  }

  const supabase = await createClient()

  const { error: tripError } = await supabase
    .from("trips")
    .update({ trip_status: "cancelled" })
    .eq("id", tripId)
    .eq("org_id", user.orgId as number)
  if (tripError) return { ok: false, error: tripError.message }
  await recordTripEvent(supabase, {
    orgId: user.orgId as number,
    tripId,
    action: "cancelled",
    userId: user.id,
    actorName: user.name,
    changes: [{ field: "trip_status", from: "pending", to: "cancelled" }],
    note: "Declined trip cancelled",
  })

  const { error: rowError } = await supabase
    .from("trips_cancelled_by_users")
    .update({ is_resolved: true })
    .eq("id", declinedTripRowId)
    .eq("org_id", user.orgId as number)
  if (rowError) return { ok: false, error: rowError.message }

  revalidatePath("/declined-trips")
  return { ok: true }
}
