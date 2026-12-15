import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { sendTripNotification } from "@/lib/services/notifications"
import type { createClient } from "@/lib/supabase/server"
import type { Database } from "@/lib/supabase/database.types"
import { tripAssignedMessage } from "@/lib/trips/create"
import type { PushCategory } from "@/lib/notifications/push-categories"

type Supabase = Awaited<ReturnType<typeof createClient>>

/**
 * Push-notifies a driver that a trip was assigned to them (see sendTripNotification
 * for how it is delivered). Best effort: missing push settings or a missing FCM
 * token never block the assignment.
 */
export async function notifyDriverOfTrip(
  supabase: Supabase,
  orgId: number,
  driverId: number,
  tripId: number
): Promise<boolean> {
  try {
    const [{ data: driver }, { data: trip }] = await Promise.all([
      supabase.from("drivers").select("uuid").eq("org_id", orgId).eq("id", driverId).maybeSingle(),
      supabase
        .from("trips")
        .select("trip_number, appointment_date, appointment_time_only, passenger_id")
        .eq("org_id", orgId)
        .eq("id", tripId)
        .maybeSingle(),
    ])
    if (!driver?.uuid || !trip) return false

    const { data: passenger } = trip.passenger_id
      ? await supabase.from("passengers").select("uuid").eq("id", trip.passenger_id).maybeSingle()
      : { data: null }
    const uuids = [driver.uuid, passenger?.uuid].filter((u): u is string => !!u)
    const { data: users } = await supabase.from("users").select("id, uuid, name").in("uuid", uuids)
    const driverUser = users?.find((u) => u.uuid === driver.uuid)
    if (!driverUser) return false

    const { title, message } = tripAssignedMessage({
      tripNumber: trip.trip_number ?? `#${tripId}`,
      date: trip.appointment_date,
      time: trip.appointment_time_only,
      passengerName: users?.find((u) => u.uuid === passenger?.uuid)?.name ?? null,
    })
    const result = await sendTripNotification({ userId: driverUser.id, title, message, tripId, userType: "driver", orgId, category: "trip_assigned" })
    if (!result.ok) console.warn(`[trips] driver ${driverId} not notified for trip ${tripId}: ${result.error}`)
    return result.ok
  } catch (err) {
    console.warn(`[trips] notification for trip ${tripId} failed`, err)
    return false
  }
}

type Db = SupabaseClient<Database>

/** The trip's assigned driver and the `users.id` of its passenger, within one org. */
export async function tripNotifyTarget(
  supabase: Db,
  orgId: number,
  tripId: number
): Promise<{ driverId: number | null; passengerUserId: number | null } | null> {
  const { data: trip } = await supabase
    .from("trips")
    .select("driver_id, passenger_id")
    .eq("org_id", orgId)
    .eq("id", tripId)
    .maybeSingle()
  if (!trip) return null
  let passengerUserId: number | null = null
  if (trip.passenger_id) {
    const { data: passenger } = await supabase
      .from("passengers")
      .select("uuid")
      .eq("id", trip.passenger_id)
      .maybeSingle()
    if (passenger?.uuid) {
      const { data: user } = await supabase
        .from("users")
        .select("id")
        .eq("uuid", passenger.uuid)
        .maybeSingle()
      passengerUserId = user?.id ?? null
    }
  }
  return { driverId: trip.driver_id ?? null, passengerUserId }
}

/** `users.id` for a driver row, or null. */
export async function driverUserId(supabase: Db, orgId: number, driverId: number): Promise<number | null> {
  const { data: driver } = await supabase
    .from("drivers")
    .select("uuid")
    .eq("org_id", orgId)
    .eq("id", driverId)
    .maybeSingle()
  if (!driver?.uuid) return null
  const { data: user } = await supabase.from("users").select("id").eq("uuid", driver.uuid).maybeSingle()
  return user?.id ?? null
}

/** Push to a trip's passenger. Best effort: never throws. */
export async function notifyTripPassenger(
  supabase: Db,
  orgId: number,
  tripId: number,
  title: string,
  message: string,
  category: PushCategory = "trip_changes"
): Promise<boolean> {
  try {
    const target = await tripNotifyTarget(supabase, orgId, tripId)
    if (!target?.passengerUserId) return false
    const r = await sendTripNotification({
      userId: target.passengerUserId, title, message, tripId, userType: "passenger", orgId, category,
    })
    return r.ok
  } catch (err) {
    console.warn(`[trips] passenger notification for trip ${tripId} failed`, err)
    return false
  }
}

/** Push to one driver by `drivers.id` about a trip. Best effort: never throws. */
export async function notifyDriverById(
  supabase: Db,
  orgId: number,
  driverId: number,
  tripId: number,
  title: string,
  message: string,
  category: PushCategory = "trip_changes"
): Promise<boolean> {
  return notifyDriver(supabase, orgId, driverId, { category, title, message, tripId })
}

/**
 * Push to one driver by `drivers.id` about anything (support reply, document review, payment...).
 * `data` reaches the app next to `type` (the category) so a tap opens the right screen. Best effort: never throws.
 */
export async function notifyDriver(
  supabase: Db,
  orgId: number,
  driverId: number,
  n: { category: PushCategory; title: string; message: string; tripId?: number | null; data?: Record<string, string> }
): Promise<boolean> {
  try {
    const userId = await driverUserId(supabase, orgId, driverId)
    if (!userId) return false
    const r = await sendTripNotification({
      userId,
      title: n.title,
      message: n.message,
      tripId: n.tripId ?? 0,
      userType: "driver",
      orgId,
      category: n.category,
      data: n.data,
    })
    return r.ok
  } catch (err) {
    console.warn(`[push] driver ${driverId} ${n.category} notification failed`, err)
    return false
  }
}

/** Broadcast to every user of a role in the org (userId 0 means "all of userType"). */
export async function notifyRole(
  orgId: number,
  userType: "desktop" | "driver",
  tripId: number,
  title: string,
  message: string,
  category: PushCategory = userType === "driver" ? "open_trips" : "dispatch_alerts"
): Promise<boolean> {
  try {
    const r = await sendTripNotification({ userId: 0, title, message, tripId, userType, orgId, category })
    return r.ok
  } catch (err) {
    console.warn(`[trips] ${userType} broadcast for trip ${tripId} failed`, err)
    return false
  }
}
