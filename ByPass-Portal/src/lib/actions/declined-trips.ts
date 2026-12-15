"use server"

import { revalidatePath } from "next/cache"

import { describeDbError } from "@/lib/api/db-errors"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { randomOtp } from "@/lib/trips/create"
import { recordTripEvent } from "@/lib/trips/events"

export type ActionResult = { ok: true } | { ok: false; error: string }

const dbMessage = (err: unknown) => describeDbError(err as { code?: string; message?: string }).message

/**
 * Gives a declined trip to another driver (driverId) or cancels it (null). Same order as the REST route
 * POST /declined-trips/:id/resolve: validate, close the pool entry only if still open (so two dispatchers
 * can't both resolve it), change the trip only if it is still as read, and reopen the entry if that fails.
 * Ports DeclinedTripsController from the Flutter app, updating `trips` by its real id.
 */
async function resolveDeclined(declinedTripRowId: number, tripId: number, driverId: number | null): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlDispatch(user)) {
    return { ok: false, error: "You don't have permission to manage declined trips." }
  }
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (![declinedTripRowId, tripId, driverId ?? 1].every((n) => Number.isInteger(n) && n > 0)) {
    return { ok: false, error: "That declined trip wasn't found." }
  }
  const orgId = user.orgId
  const supabase = await createClient()

  const [rowRes, tripRes, driverRes] = await Promise.all([
    supabase.from("trips_cancelled_by_users").select("id, trip_id, is_resolved").eq("id", declinedTripRowId).eq("org_id", orgId).maybeSingle(),
    supabase.from("trips").select("id, trip_status, driver_id, trip_type, pick_up_otp, return_pick_up_otp").eq("id", tripId).eq("org_id", orgId).maybeSingle(),
    driverId
      ? supabase.from("drivers").select("id, is_inactive").eq("id", driverId).eq("org_id", orgId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  const readError = rowRes.error ?? tripRes.error ?? driverRes.error
  if (readError) return { ok: false, error: dbMessage(readError) }
  const row = rowRes.data
  const before = tripRes.data
  if (!row || row.trip_id !== tripId || !before) return { ok: false, error: "That declined trip wasn't found." }
  if (row.is_resolved) return { ok: false, error: "This declined trip was already handled. Refresh the list." }
  if (before.trip_status === "completed") return { ok: false, error: "This trip is already completed." }
  if (driverId) {
    const driver = driverRes.data as { is_inactive: boolean | null } | null
    if (!driver) return { ok: false, error: "Driver not found in your organization." }
    if (driver.is_inactive) return { ok: false, error: "That driver is inactive." }
  }

  const { data: closed, error: closeError } = await supabase
    .from("trips_cancelled_by_users")
    .update(driverId ? { is_resolved: true, accepted_by: driverId } : { is_resolved: true })
    .eq("id", declinedTripRowId)
    .eq("org_id", orgId)
    .eq("is_resolved", false)
    .select("id")
  if (closeError) return { ok: false, error: dbMessage(closeError) }
  if (!closed || closed.length === 0) return { ok: false, error: "This declined trip was already handled. Refresh the list." }

  const patch: Record<string, unknown> = driverId
    ? {
        trip_status: "pending",
        driver_id: driverId,
        pick_up_otp: before.pick_up_otp || randomOtp(),
        ...(before.trip_type === "round" ? { return_pick_up_otp: before.return_pick_up_otp || randomOtp() } : {}),
      }
    : { trip_status: "cancelled" }
  const { data: changed, error: tripError } = await supabase
    .from("trips")
    .update(patch as never)
    .eq("id", tripId)
    .eq("org_id", orgId)
    .eq("trip_status", before.trip_status as never)
    .select("id")

  if (tripError || !changed || changed.length === 0) {
    const { error: reopenError } = await supabase
      .from("trips_cancelled_by_users")
      .update({ is_resolved: false, accepted_by: null })
      .eq("id", declinedTripRowId)
      .eq("org_id", orgId)
    if (reopenError) console.error(`[declined-trips] reopening entry ${declinedTripRowId} failed`, reopenError)
    return {
      ok: false,
      error: tripError ? dbMessage(tripError) : "The trip changed while you were resolving it. Refresh and try again.",
    }
  }

  await recordTripEvent(supabase, {
    orgId,
    tripId,
    action: driverId ? "assigned" : "cancelled",
    userId: user.id,
    actorName: user.name,
    changes: driverId
      ? [
          { field: "driver_id", from: before.driver_id, to: driverId },
          ...(before.trip_status !== "pending" ? [{ field: "trip_status", from: before.trip_status, to: "pending" }] : []),
        ]
      : [{ field: "trip_status", from: before.trip_status, to: "cancelled" }],
    note: driverId ? "Declined trip given to another driver" : "Declined trip cancelled",
  })

  revalidatePath("/declined-trips")
  revalidatePath("/trips")
  return { ok: true }
}

export async function resolveDeclinedTripWithDriver(
  declinedTripRowId: number,
  tripId: number,
  driverId: number
): Promise<ActionResult> {
  return resolveDeclined(declinedTripRowId, tripId, driverId)
}

export async function cancelDeclinedTrip(declinedTripRowId: number, tripId: number): Promise<ActionResult> {
  return resolveDeclined(declinedTripRowId, tripId, null)
}
