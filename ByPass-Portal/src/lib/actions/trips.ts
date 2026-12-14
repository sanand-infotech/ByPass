"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { getTripDetail, type TripDetail } from "@/lib/data/trips"
import { getTripHistory, type TripHistory } from "@/lib/data/trip-events"
import { hasOlaMapsCredentials, olaGeocode } from "@/lib/ola-maps/client"
import { notifyDriverOfTrip } from "@/lib/services/trip-notify"
import { createClient } from "@/lib/supabase/server"
import type { TripStatus, TripType } from "@/lib/supabase/database.types"
import { addressChanged, buildTripInsert, buildTripUpdate, createTripSchema, randomOtp } from "@/lib/trips/create"
import { getDispatchRules, getFundingSourceRules } from "@/lib/data/dispatch-settings"
import { DEFAULT_RULES, diffTrip, willCallPickup, type DispatchRules } from "@/lib/dispatch/rules"
import { getPassengerTripDefaults, type PassengerTripDefaults } from "@/lib/data/passenger-defaults"
import { recordTripEvent } from "@/lib/trips/events"
import { applyNoShow } from "@/lib/trips/no-show"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { buildBookingSuggestions, toAddress, type BookingSuggestions } from "@/lib/trips/suggestions"

/** Not a mutation — fetches one trip's full detail for the client-triggered
 * details sheet (which opens from a row click, so it can't be a plain
 * server-rendered page load). Server Actions can return data, not just
 * perform writes; this is the standard pattern for that. */
export async function getTripDetailAction(tripId: number): Promise<TripDetail | null> {
  const user = await requireCurrentUser()
  if (!user.orgId) return null
  return getTripDetail(user.orgId, tripId)
}

/** A trip's change history for the details dialog. */
export async function getTripHistoryAction(tripId: number): Promise<TripHistory> {
  const user = await requireCurrentUser()
  if (!user.orgId || !Number.isInteger(tripId)) return { entries: [], enabled: true }
  return getTripHistory(user.orgId, tripId)
}

// Ported from TripsController.updateTripsStatus /
// TripsController.assignDriverToTrip in
// routeme/desktopadmin/lib/controller/dispatch/trips/all_trips_controller.dart
//
// Assigning a driver (here or on a new trip) sends the driver a push
// notification through the trips_notifications Edge Function, best effort.
// Passenger SMS (Twilio) from the Flutter console is still not ported.

export type ActionResult = { ok: true; notified?: boolean } | { ok: false; error: string }

export async function updateTripStatus(
  tripId: number,
  status: TripStatus
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlDispatch(user)) {
    return { ok: false, error: "You don't have permission to change trips." }
  }

  const supabase = await createClient()
  const { data: before } = await supabase
    .from("trips")
    .select("trip_status")
    .eq("id", tripId)
    .eq("org_id", user.orgId as number)
    .maybeSingle()
  const { error } = await supabase
    .from("trips")
    .update({ trip_status: status })
    .eq("id", tripId)
    .eq("org_id", user.orgId as number)

  if (error) return { ok: false, error: error.message }

  if (before && before.trip_status !== status) {
    await recordTripEvent(supabase, {
      orgId: user.orgId as number,
      tripId,
      action: status === "cancelled" ? "cancelled" : "status",
      userId: user.id,
      actorName: user.name,
      changes: [{ field: "trip_status", from: before.trip_status, to: status }],
    })
  }

  revalidatePath("/trips")
  revalidatePath("/schedule")
  return { ok: true }
}

export async function assignDriverToTrip(
  tripId: number,
  driverId: number
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlDispatch(user)) {
    return { ok: false, error: "You don't have permission to assign drivers." }
  }

  const supabase = await createClient()

  const { data: trip } = await supabase
    .from("trips")
    .select("trip_status, trip_type, pick_up_otp, return_pick_up_otp, driver_id")
    .eq("id", tripId)
    .eq("org_id", user.orgId as number)
    .maybeSingle()

  if (!trip) return { ok: false, error: "Trip not found." }
  const { data: driver } = await supabase
    .from("drivers")
    .select("id, is_inactive")
    .eq("id", driverId)
    .eq("org_id", user.orgId as number)
    .maybeSingle()
  if (!driver) return { ok: false, error: "Driver not found in your organization." }
  if (driver.is_inactive) return { ok: false, error: "That driver is inactive." }
  if (trip.trip_status === "completed" || trip.trip_status === "cancelled") {
    return {
      ok: false,
      error: `Cannot assign a driver to a ${trip.trip_status} trip.`,
    }
  }

  const update: {
    driver_id: number
    pick_up_otp: string
    return_pick_up_otp?: string
  } = {
    driver_id: driverId,
    pick_up_otp: trip.pick_up_otp || randomOtp(),
  }
  if ((trip.trip_type as TripType | null) === "round") {
    update.return_pick_up_otp = trip.return_pick_up_otp || randomOtp()
  }

  const { error } = await supabase
    .from("trips")
    .update(update)
    .eq("id", tripId)
    .eq("org_id", user.orgId as number)

  if (error) return { ok: false, error: error.message }

  if (trip.driver_id !== driverId) {
    await recordTripEvent(supabase, {
      orgId: user.orgId as number,
      tripId,
      action: "assigned",
      userId: user.id,
      actorName: user.name,
      changes: [{ field: "driver_id", from: trip.driver_id, to: driverId }],
    })
  }
  const notified = await notifyDriverOfTrip(supabase, user.orgId as number, driverId, tripId)
  revalidatePath("/trips")
  revalidatePath("/schedule")
  return { ok: true, notified }
}

export type CreateTripResult =
  | { ok: true; id: number; tripNumber: string; date: string; notified: boolean; geocoded: boolean }
  | { ok: false; error: string }

function addressLine(a: Record<string, unknown>) {
  return [a.street, a.city, [a.state, a.zipcode].filter(Boolean).join(" ")]
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean)
    .join(", ")
}

async function geocodeLine(line: string): Promise<{ lat: number; lon: number } | null> {
  if (!line || !hasOlaMapsCredentials()) return null
  try {
    const [hit] = await olaGeocode(line)
    return hit ? { lat: hit.lat, lon: hit.lon } : null
  } catch {
    return null
  }
}

/**
 * The portal's "New trip" form. Same validation and row shape as
 * POST /api/v1/trips (shared in lib/trips/create), plus: the passenger,
 * driver and funding source must belong to this org, addresses are geocoded
 * when the maps service is configured, and an assigned driver is notified.
 */
export async function createTripAction(input: unknown): Promise<CreateTripResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to create trips." }

  const parsed = createTripSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the trip details." }
  const v = parsed.data
  const orgId = user.orgId
  const supabase = await createClient()

  const [{ data: passenger }, { data: driver }, { data: funding }] = await Promise.all([
    supabase.from("passengers").select("id, is_active").eq("org_id", orgId).eq("id", v.passengerId).maybeSingle(),
    v.driverId
      ? supabase.from("drivers").select("id, is_inactive").eq("org_id", orgId).eq("id", v.driverId).maybeSingle()
      : Promise.resolve({ data: null }),
    v.fundingSourceId
      ? supabase.from("funding_sources").select("id").eq("org_id", orgId).eq("id", v.fundingSourceId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (!passenger) return { ok: false, error: "Passenger not found in your organization." }
  if (!passenger.is_active) return { ok: false, error: "That passenger is disabled. Re-enable them first." }
  const authError = await authorizationRule(supabase, orgId, v.fundingSourceId ?? null, v.authorization ?? null)
  if (authError) return { ok: false, error: authError }
  if (v.driverId && !driver) return { ok: false, error: "Driver not found in your organization." }
  if (driver?.is_inactive) return { ok: false, error: "That driver is inactive." }
  if (v.fundingSourceId && !funding) return { ok: false, error: "Funding source not found." }

  const [pickup, drop] = await Promise.all([
    v.pickupLatlong ? Promise.resolve(null) : geocodeLine(addressLine(v.pickUpAddress)),
    v.dropLatlong ? Promise.resolve(null) : geocodeLine(addressLine(v.dropOffAddress)),
  ])
  const row = buildTripInsert(orgId, {
    ...v,
    pickupLatlong: v.pickupLatlong ?? pickup,
    dropLatlong: v.dropLatlong ?? drop,
  })

  const { data, error } = await supabase
    .from("trips")
    .insert(row as never)
    .select("id, trip_number, appointment_date")
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? "Could not create the trip." }

  const created = data as { id: number; trip_number: string | null; appointment_date: string | null }
  await recordTripEvent(supabase, { orgId, tripId: created.id, action: "created", userId: user.id, actorName: user.name })
  const notified = v.driverId ? await notifyDriverOfTrip(supabase, orgId, v.driverId, created.id) : false
  revalidatePath("/trips")
  revalidatePath("/schedule")
  revalidatePath("/home")
  return {
    ok: true,
    id: created.id,
    tripNumber: created.trip_number ?? row.trip_number,
    date: created.appointment_date ?? v.tripDate,
    notified,
    geocoded: !!(row.pickup_latlong && !v.pickupLatlong),
  }
}

export type UpdateTripResult =
  | { ok: true; id: number; tripNumber: string; date: string; notified: boolean }
  | { ok: false; error: string }

/**
 * Edits a pending trip from the trip form. Trips already under way or done
 * stay as recorded (book a copy instead). Addresses are re-geocoded only when
 * they change; a newly assigned driver gets pickup codes and a notification.
 */
export async function updateTripAction(tripId: number, input: unknown): Promise<UpdateTripResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to edit trips." }
  if (!Number.isInteger(tripId) || tripId <= 0) return { ok: false, error: "Trip not found." }

  const parsed = createTripSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the trip details." }
  const v = parsed.data
  const orgId = user.orgId
  const supabase = await createClient()

  const { data: existing } = await supabase
    .from("trips")
    .select("*")
    .eq("org_id", orgId)
    .eq("id", tripId)
    .maybeSingle()
  if (!existing) return { ok: false, error: "Trip not found in your organization." }
  if (existing.trip_status && existing.trip_status !== "pending") {
    return {
      ok: false,
      error: "This trip has already started or finished, so it can't be changed. Book it again as a new trip instead.",
    }
  }

  const [{ data: passenger }, { data: driver }, { data: funding }] = await Promise.all([
    supabase.from("passengers").select("id, is_active").eq("org_id", orgId).eq("id", v.passengerId).maybeSingle(),
    v.driverId
      ? supabase.from("drivers").select("id, is_inactive").eq("org_id", orgId).eq("id", v.driverId).maybeSingle()
      : Promise.resolve({ data: null }),
    v.fundingSourceId
      ? supabase.from("funding_sources").select("id").eq("org_id", orgId).eq("id", v.fundingSourceId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (!passenger) return { ok: false, error: "Passenger not found in your organization." }
  // A disabled passenger can stay on their own trip, but not be newly chosen.
  if (!passenger.is_active && passenger.id !== existing.passenger_id) {
    return { ok: false, error: "That passenger is disabled. Re-enable them first." }
  }
  if (v.driverId && !driver) return { ok: false, error: "Driver not found in your organization." }
  if (driver?.is_inactive && v.driverId !== existing.driver_id) return { ok: false, error: "That driver is inactive." }
  if (v.fundingSourceId && !funding) return { ok: false, error: "Funding source not found." }
  const authError = await authorizationRule(supabase, orgId, v.fundingSourceId ?? null, v.authorization ?? null)
  if (authError) return { ok: false, error: authError }
  const lockError = await billedLockRule(supabase, orgId, existing, v.fundingSourceId ?? null)
  if (lockError) return { ok: false, error: lockError }

  const pickupMoved = addressChanged(existing.pick_up_address, v.pickUpAddress)
  const dropMoved = addressChanged(existing.drop_off_address, v.dropOffAddress)
  // A moved address keeps the exact point the dispatcher picked (suggestion or map); otherwise it is geocoded.
  const [pickup, drop] = await Promise.all([
    pickupMoved && !v.pickupLatlong ? geocodeLine(addressLine(v.pickUpAddress)) : Promise.resolve(undefined),
    dropMoved && !v.dropLatlong ? geocodeLine(addressLine(v.dropOffAddress)) : Promise.resolve(undefined),
  ])
  const patch = buildTripUpdate(
    {
      ...v,
      pickupLatlong: pickupMoved ? (v.pickupLatlong ?? pickup ?? null) : undefined,
      dropLatlong: dropMoved ? (v.dropLatlong ?? drop ?? null) : undefined,
    },
    { driverId: existing.driver_id, pickUpOtp: existing.pick_up_otp, returnPickUpOtp: existing.return_pick_up_otp }
  )

  const { error } = await supabase.from("trips").update(patch as never).eq("org_id", orgId).eq("id", tripId)
  if (error) return { ok: false, error: error.message }

  await recordTripEvent(supabase, {
    orgId,
    tripId,
    action: "updated",
    userId: user.id,
    actorName: user.name,
    changes: diffTrip(existing as Record<string, unknown>, patch),
  })

  const newDriver = v.driverId != null && v.driverId !== existing.driver_id
  const notified = newDriver ? await notifyDriverOfTrip(supabase, orgId, v.driverId!, tripId) : false
  revalidatePath("/trips")
  revalidatePath("/schedule")
  revalidatePath("/home")
  return { ok: true, id: tripId, tripNumber: existing.trip_number ?? `#${tripId}`, date: v.tripDate, notified }
}

export type TripFormOptions = {
  passengers: {
    id: number
    name: string
    phone: string | null
    address: { street: string; city: string; state: string; zipcode: string } | null
    defaults: PassengerTripDefaults | null
  }[]
  fundingSources: { id: number; name: string; requiresAuthorization: boolean }[]
  rules: Pick<DispatchRules, "pickupCalc" | "pickupLeadMinutes" | "averageSpeedMph" | "returnAfterMinutes" | "serviceLevels">
}

/** Options for the New trip form: active passengers (with home address and trip defaults), funding sources and the org's pickup rules. */
export async function getTripFormOptionsAction(): Promise<TripFormOptions> {
  const user = await requireCurrentUser()
  const noRules = {
    pickupCalc: DEFAULT_RULES.pickupCalc,
    pickupLeadMinutes: DEFAULT_RULES.pickupLeadMinutes,
    averageSpeedMph: DEFAULT_RULES.averageSpeedMph,
    returnAfterMinutes: DEFAULT_RULES.returnAfterMinutes,
    serviceLevels: DEFAULT_RULES.serviceLevels,
  }
  if (!user.orgId || !canControlDispatch(user)) return { passengers: [], fundingSources: [], rules: noRules }
  const supabase = await createClient()
  const [{ data: pax }, sources, rules, defaults] = await Promise.all([
    supabase.from("passengers").select("id, uuid").eq("org_id", user.orgId).eq("is_active", true).limit(5000),
    getFundingSourceRules(supabase, user.orgId),
    getDispatchRules(supabase, user.orgId),
    getPassengerTripDefaults(supabase, user.orgId),
  ])
  const funding = [...sources.values()].filter((f) => f.isActive).sort((a, b) => a.name.localeCompare(b.name))
  const uuids = (pax ?? []).map((p) => p.uuid).filter((u): u is string => !!u)
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name, mobile, address").in("uuid", uuids)
    : { data: [] }
  const byUuid = new Map((users ?? []).map((u) => [u.uuid, u]))
  return {
    passengers: (pax ?? [])
      .map((p) => {
        const u = p.uuid ? byUuid.get(p.uuid) : null
        const a = u?.address as Record<string, unknown> | null
        return {
          id: p.id,
          name: u?.name || `Passenger #${p.id}`,
          phone: u?.mobile ?? null,
          address:
            a && typeof a === "object" && !Array.isArray(a)
              ? { street: String(a.street ?? ""), city: String(a.city ?? ""), state: String(a.state ?? ""), zipcode: String(a.zipcode ?? "") }
              : null,
          defaults: defaults.byId.get(p.id) ?? null,
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    fundingSources: funding.map((f) => ({ id: f.id, name: f.name, requiresAuthorization: f.requiresAuthorization })),
    rules: {
      pickupCalc: rules.pickupCalc,
      pickupLeadMinutes: rules.pickupLeadMinutes,
      averageSpeedMph: rules.averageSpeedMph,
      returnAfterMinutes: rules.returnAfterMinutes,
      serviceLevels: rules.serviceLevels,
    },
  }
}

const HISTORY_TRIPS = 60

/**
 * Suggestions for booking this passenger: the places they travel between (home first), their usual
 * destination, and their last trip to repeat. Reads their latest trips only; empty for other orgs' passengers.
 */
export async function getPassengerBookingSuggestionsAction(passengerId: number): Promise<BookingSuggestions> {
  const empty: BookingSuggestions = { places: [], usualDestination: null, lastTrip: null, usualNotes: null, tripCount: 0 }
  const user = await requireCurrentUser()
  if (!user.orgId || !canControlDispatch(user) || !Number.isInteger(passengerId) || passengerId <= 0) return empty
  const supabase = await createClient()
  const [{ data: passenger }, tripsResult] = await Promise.all([
    supabase.from("passengers").select("uuid").eq("org_id", user.orgId).eq("id", passengerId).maybeSingle(),
    supabase
      .from("trips")
      .select(
        "trip_date, trip_time_only, appointment_time_only, return_trip_time_only, trip_type, trip_way, trip_status, space_type, funding_source, authorization, pickup_comment, destination_name, pick_up_address, drop_off_address, pickup_latlong, drop_latlong"
      )
      .eq("org_id", user.orgId)
      .eq("passenger_id", passengerId)
      .order("trip_date", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_TRIPS),
  ])
  if (!passenger) return empty
  const { data: owner } = passenger.uuid
    ? await supabase.from("users").select("address").eq("uuid", passenger.uuid).maybeSingle()
    : { data: null }
  if (tripsResult.error) console.warn("[trips] booking suggestions unavailable", tripsResult.error.message)
  return buildBookingSuggestions((tripsResult.data ?? []) as never, toAddress(owner?.address ?? null))
}
/** A funding source that requires authorization refuses a trip without one. */
async function authorizationRule(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: number,
  fundingSourceId: number | null,
  authorization: string | null
): Promise<string | null> {
  if (!fundingSourceId || (authorization ?? "").trim()) return null
  const source = (await getFundingSourceRules(supabase, orgId, [fundingSourceId])).get(fundingSourceId)
  return source?.requiresAuthorization ? `${source.name} requires an authorization number for every trip.` : null
}

/** A billed trip under a funding source that locks charges keeps its funding source (and so its charges). */
async function billedLockRule(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: number,
  existing: { billed_at?: string | null; funding_source: number | null },
  nextFundingSourceId: number | null
): Promise<string | null> {
  if (!existing.billed_at || !existing.funding_source || existing.funding_source === nextFundingSourceId) return null
  const source = (await getFundingSourceRules(supabase, orgId, [existing.funding_source])).get(existing.funding_source)
  return source?.lockChargesAfterBilled
    ? `This trip has been billed to ${source.name}, which locks charges after billing, so its funding source can't change.`
    : null
}

type TripChangeResult = { ok: true; message: string } | { ok: false; error: string }

async function loadTripForChange(tripId: number) {
  const user = await requireCurrentUser()
  if (!user.orgId) return { error: "Your account isn't linked to an organization." } as const
  if (!canControlDispatch(user)) return { error: "You don't have permission to change trips." } as const
  if (!Number.isInteger(tripId) || tripId <= 0) return { error: "Trip not found." } as const
  const supabase = await createClient()
  const { data: trip } = await supabase.from("trips").select("*").eq("org_id", user.orgId).eq("id", tripId).maybeSingle()
  if (!trip) return { error: "Trip not found in your organization." } as const
  return { user, orgId: user.orgId, supabase, trip } as const
}

function revalidateTrips() {
  revalidatePath("/trips")
  revalidatePath("/schedule")
  revalidatePath("/home")
}

/** Brings a cancelled trip back as pending (keeping its driver), and clears a no-show mark. */
export async function uncancelTripAction(tripId: number): Promise<TripChangeResult> {
  const loaded = await loadTripForChange(tripId)
  if ("error" in loaded) return { ok: false, error: loaded.error as string }
  const { user, orgId, supabase, trip } = loaded
  if (trip.trip_status !== "cancelled") return { ok: false, error: "Only a cancelled trip can be brought back." }

  const patch: Record<string, unknown> = { trip_status: "pending", user_cancellation_reason: null, cancelled_by_passenger: false, no_show_at: null }
  let { error } = await supabase.from("trips").update(patch as never).eq("org_id", orgId).eq("id", tripId)
  if (error && missingColumn(error) === "no_show_at") {
    delete patch.no_show_at
    ;({ error } = await supabase.from("trips").update(patch as never).eq("org_id", orgId).eq("id", tripId))
  }
  if (error) return { ok: false, error: error.message }

  await recordTripEvent(supabase, {
    orgId,
    tripId,
    action: "uncancelled",
    userId: user.id,
    actorName: user.name,
    changes: [{ field: "trip_status", from: "cancelled", to: "pending" }],
    note: trip.no_show_at ? "No-show mark cleared" : null,
  })
  revalidateTrips()
  return { ok: true, message: `Trip ${trip.trip_number ?? `#${tripId}`} is back on the schedule.` }
}

/** Marks the passenger a no-show: the trip is cancelled, and the return leg too when the org's rules say so. */
export async function markNoShowAction(tripId: number): Promise<TripChangeResult> {
  const loaded = await loadTripForChange(tripId)
  if ("error" in loaded) return { ok: false, error: loaded.error as string }
  const { user, orgId, supabase, trip } = loaded
  const result = await applyNoShow(supabase, orgId, trip, { userId: user.id, actorName: user.name })
  if (!result.ok) return { ok: false, error: result.error }
  revalidateTrips()
  return {
    ok: true,
    message: result.returnCancelled
      ? "Marked as a no-show. The return leg was cancelled too."
      : "Marked as a no-show.",
  }
}

/**
 * The passenger called: a will-call leg gets a pickup time of now plus the
 * org's will-call offset. The return leg when the outbound is done, else the outbound.
 */
export async function activateWillCallAction(tripId: number, nowMinutes: number): Promise<TripChangeResult> {
  const loaded = await loadTripForChange(tripId)
  if ("error" in loaded) return { ok: false, error: loaded.error as string }
  const { user, orgId, supabase, trip } = loaded
  if (trip.trip_status === "cancelled" || trip.trip_status === "completed") {
    return { ok: false, error: `This trip is already ${trip.trip_status}.` }
  }
  const returnLeg = trip.trip_type === "round" && !!trip.appt_completed
  const field = returnLeg ? "return_trip_time_only" : "trip_time_only"
  if (trip[field]) return { ok: false, error: "This leg already has a pickup time." }
  if (!Number.isFinite(nowMinutes) || nowMinutes < 0 || nowMinutes >= 24 * 60) return { ok: false, error: "Invalid time." }

  const rules = await getDispatchRules(supabase, orgId)
  const time = willCallPickup(nowMinutes, rules)
  const { error } = await supabase.from("trips").update({ [field]: time } as never).eq("org_id", orgId).eq("id", tripId)
  if (error) return { ok: false, error: error.message }

  await recordTripEvent(supabase, {
    orgId,
    tripId,
    action: "will_call_activated",
    userId: user.id,
    actorName: user.name,
    changes: [{ field, from: null, to: time }],
    note: `Pickup set ${rules.willCallOffsetMinutes} min after the call`,
  })
  if (trip.driver_id) await notifyDriverOfTrip(supabase, orgId, trip.driver_id, tripId)
  revalidateTrips()
  return { ok: true, message: `${returnLeg ? "Return pickup" : "Pickup"} set for ${time.slice(0, 5)}.` }
}
