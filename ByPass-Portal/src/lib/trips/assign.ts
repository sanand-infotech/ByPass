import "server-only"

import { describeDbError } from "@/lib/api/db-errors"
import { notifyDriverOfTrip } from "@/lib/services/trip-notify"
import type { createClient } from "@/lib/supabase/server"
import type { TripType } from "@/lib/supabase/database.types"
import { randomOtp } from "@/lib/trips/create"
import { recordTripEvent } from "@/lib/trips/events"

type Supabase = Awaited<ReturnType<typeof createClient>>

export type AssignResult = { ok: true; notified: boolean } | { ok: false; error: string }

/**
 * Puts a driver on a trip: the driver must be in the org and active, the trip
 * not completed or cancelled. Gives the trip its pickup codes (both legs on a
 * round trip), records an "assigned" history line and notifies the driver.
 * The caller checks permissions and revalidates pages.
 *
 * `onlyIfUnassigned` (auto-assign) refuses a trip that already has a driver
 * or is no longer pending, and makes the write conditional on driver_id still
 * being empty so a dispatcher assigning by hand at the same moment wins.
 */
export async function assignTripToDriver(
  supabase: Supabase,
  actor: { orgId: number; userId: number; actorName: string | null },
  tripId: number,
  driverId: number,
  opts: { onlyIfUnassigned?: boolean; date?: string } = {}
): Promise<AssignResult> {
  const { orgId } = actor
  const { data: trip } = await supabase
    .from("trips")
    .select("trip_status, trip_type, pick_up_otp, return_pick_up_otp, driver_id, appointment_date")
    .eq("id", tripId)
    .eq("org_id", orgId)
    .maybeSingle()

  if (!trip) return { ok: false, error: "Trip not found." }
  const { data: driver } = await supabase
    .from("drivers")
    .select("id, is_inactive")
    .eq("id", driverId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (!driver) return { ok: false, error: "Driver not found in your organization." }
  if (driver.is_inactive) return { ok: false, error: "That driver is inactive." }
  if (trip.trip_status === "completed" || trip.trip_status === "cancelled") {
    return { ok: false, error: `Cannot assign a driver to a ${trip.trip_status} trip.` }
  }
  if (opts.onlyIfUnassigned) {
    if (trip.driver_id != null) return { ok: false, error: "Already has a driver; left as is." }
    if (trip.trip_status && trip.trip_status !== "pending") return { ok: false, error: "No longer pending; left as is." }
    if (opts.date && trip.appointment_date !== opts.date) return { ok: false, error: "Moved to another day; left as is." }
  }

  const update: { driver_id: number; pick_up_otp: string; return_pick_up_otp?: string } = {
    driver_id: driverId,
    pick_up_otp: trip.pick_up_otp || randomOtp(),
  }
  if ((trip.trip_type as TripType | null) === "round") {
    update.return_pick_up_otp = trip.return_pick_up_otp || randomOtp()
  }

  if (opts.onlyIfUnassigned) {
    const { data: written, error } = await supabase
      .from("trips")
      .update(update)
      .eq("id", tripId)
      .eq("org_id", orgId)
      .is("driver_id", null)
      .select("id")
    if (error) return { ok: false, error: describeDbError(error).message }
    if (!written || written.length === 0) return { ok: false, error: "Already has a driver; left as is." }
  } else {
    const { error } = await supabase.from("trips").update(update).eq("id", tripId).eq("org_id", orgId)
    if (error) return { ok: false, error: describeDbError(error).message }
  }

  if (trip.driver_id !== driverId) {
    await recordTripEvent(supabase, {
      orgId,
      tripId,
      action: "assigned",
      userId: actor.userId,
      actorName: actor.actorName,
      changes: [{ field: "driver_id", from: trip.driver_id, to: driverId }],
    })
  }
  const notified = await notifyDriverOfTrip(supabase, orgId, driverId, tripId)
  return { ok: true, notified }
}
