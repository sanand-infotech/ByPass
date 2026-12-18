import "server-only"

import type { MobilityCtx } from "@/lib/mobility/server"
import type { SearchQuery } from "@/lib/mobility/rides"

/**
 * Reading shared rides and bookings for /api/v1/mobility/rides and /bookings. Everything is read with the
 * caller's own session, so RLS decides what they see (an open ride, a ride they're on, their own bookings).
 * Other people appear only through account_public / vehicle_public: a name and a vehicle, never contact details.
 */

type Row = Record<string, unknown>

const RIDE_COLUMNS =
  "id, pilot_id, vehicle_id, from_name, to_name, depart_at, eta_at, route_km, route_min, seats_total, seats_booked, " +
  "price_per_seat_paise, notes, status, cancel_reason, started_at, completed_at, cancelled_at"
const BOOKING_COLUMNS =
  "id, ride_id, passenger_id, seats, fare_paise, payment_method, status, cancelled_by, cancel_reason, picked_up_at, dropped_at, cancelled_at, created_at"

export type Person = { id: string; name: string }
export type Booking = {
  id: number
  rideId: number
  seats: number
  farePaise: number
  paymentMethod: string
  status: string
  cancelledBy: string | null
  cancelReason: string | null
  pickedUpAt: string | null
  droppedAt: string | null
  createdAt: string
  passenger: Person | null
}
export type Ride = {
  id: number
  status: string
  from: { name: string; lat: number | null; lng: number | null }
  to: { name: string; lat: number | null; lng: number | null }
  departAt: string
  etaAt: string
  routeKm: number
  routeMin: number
  seatsTotal: number
  seatsBooked: number
  seatsLeft: number
  pricePerSeatPaise: number
  notes: string | null
  cancelReason: string | null
  startedAt: string | null
  completedAt: string | null
  pilot: Person | null
  vehicle: { type: string; make: string; model: string; colour: string; registration: string } | null
  /** The caller is this ride's pilot. */
  isMine: boolean
  /** The caller's own active (or latest) booking on this ride. */
  myBooking: Booking | null
  /** Every booking, for the pilot only. */
  bookings?: Booking[]
}

function booking(b: Row, people: Map<string, Person>): Booking {
  return {
    id: b.id as number,
    rideId: b.ride_id as number,
    seats: b.seats as number,
    farePaise: b.fare_paise as number,
    paymentMethod: b.payment_method as string,
    status: b.status as string,
    cancelledBy: (b.cancelled_by as string | null) ?? null,
    cancelReason: (b.cancel_reason as string | null) ?? null,
    pickedUpAt: (b.picked_up_at as string | null) ?? null,
    droppedAt: (b.dropped_at as string | null) ?? null,
    createdAt: b.created_at as string,
    passenger: people.get(b.passenger_id as string) ?? null,
  }
}

const ACTIVE = ["confirmed", "picked_up"]

/** Turns ride rows into Ride objects: coordinates, pilot name, vehicle and the relevant bookings. */
async function hydrate(ctx: MobilityCtx, rows: Row[], opts: { withBookings: boolean }): Promise<Ride[]> {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id as number)
  const vehicleIds = [...new Set(rows.map((r) => r.vehicle_id as number))]
  const mine = rows.some((r) => r.pilot_id === ctx.authUserId)

  const [coords, vehicles, bookings] = await Promise.all([
    ctx.db.from("ride_coords").select("id, from_lat, from_lng, to_lat, to_lng").in("id", ids),
    ctx.db.from("vehicle_public").select("id, vehicle_type, make, model, colour, registration").in("id", vehicleIds),
    // RLS: a passenger sees only their own bookings; the pilot sees every booking on their rides.
    opts.withBookings || mine
      ? ctx.db.from("ride_bookings").select(BOOKING_COLUMNS).in("ride_id", ids).order("created_at")
      : ctx.db.from("ride_bookings").select(BOOKING_COLUMNS).in("ride_id", ids).eq("passenger_id", ctx.authUserId).order("created_at"),
  ])
  for (const r of [coords, vehicles, bookings]) if (r.error) throw r.error

  const peopleIds = [...new Set([...rows.map((r) => r.pilot_id as string), ...(bookings.data ?? []).map((b) => b.passenger_id as string)])]
  const people = await ctx.db.from("account_public").select("id, name").in("id", peopleIds)
  if (people.error) throw people.error
  const personById = new Map<string, Person>((people.data ?? []).map((p) => [p.id, { id: p.id, name: p.name }]))
  const coordById = new Map((coords.data ?? []).map((c) => [c.id, c]))
  const vehicleById = new Map((vehicles.data ?? []).map((v) => [v.id, v]))

  return rows.map((r) => {
    const c = coordById.get(r.id)
    const v = vehicleById.get(r.vehicle_id)
    const isMine = r.pilot_id === ctx.authUserId
    const rideBookings = (bookings.data ?? []).filter((b) => b.ride_id === r.id)
    const own = rideBookings.filter((b) => b.passenger_id === ctx.authUserId)
    const ownActive = own.find((b) => ACTIVE.includes(b.status)) ?? own[own.length - 1]
    return {
      id: r.id as number,
      status: r.status as string,
      from: { name: r.from_name as string, lat: c?.from_lat ?? null, lng: c?.from_lng ?? null },
      to: { name: r.to_name as string, lat: c?.to_lat ?? null, lng: c?.to_lng ?? null },
      departAt: r.depart_at as string,
      etaAt: r.eta_at as string,
      routeKm: Number(r.route_km),
      routeMin: r.route_min as number,
      seatsTotal: r.seats_total as number,
      seatsBooked: r.seats_booked as number,
      seatsLeft: (r.seats_total as number) - (r.seats_booked as number),
      pricePerSeatPaise: r.price_per_seat_paise as number,
      notes: (r.notes as string | null) ?? null,
      cancelReason: (r.cancel_reason as string | null) ?? null,
      startedAt: (r.started_at as string | null) ?? null,
      completedAt: (r.completed_at as string | null) ?? null,
      pilot: personById.get(r.pilot_id as string) ?? null,
      vehicle: v ? { type: v.vehicle_type, make: v.make, model: v.model, colour: v.colour, registration: v.registration } : null,
      isMine,
      myBooking: ownActive ? booking(ownActive, personById) : null,
      ...(isMine ? { bookings: rideBookings.map((b) => booking(b, personById)) } : {}),
    }
  })
}

export async function loadRide(ctx: MobilityCtx, id: number): Promise<Ride | null> {
  const { data, error } = await ctx.db.from("scheduled_rides").select(RIDE_COLUMNS).eq("id", id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const [ride] = await hydrate(ctx, [data as unknown as Row], { withBookings: false })
  return ride
}

/** The pilot's rides: upcoming first (soonest first), then the last 30 days' past ones. */
export async function myRides(ctx: MobilityCtx): Promise<Ride[]> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await ctx.db
    .from("scheduled_rides")
    .select(RIDE_COLUMNS)
    .eq("pilot_id", ctx.authUserId)
    .gte("depart_at", since)
    .order("depart_at", { ascending: true })
    .limit(100)
  if (error) throw error
  const rides = await hydrate(ctx, (data ?? []) as unknown as Row[], { withBookings: true })
  const live = rides.filter((r) => r.status === "open" || r.status === "started")
  const done = rides.filter((r) => r.status !== "open" && r.status !== "started").reverse()
  return [...live, ...done]
}

/** The passenger's bookings with their rides, newest ride first. */
export async function myBookings(ctx: MobilityCtx): Promise<Ride[]> {
  const { data: bookings, error } = await ctx.db
    .from("ride_bookings")
    .select("ride_id")
    .eq("passenger_id", ctx.authUserId)
    .order("created_at", { ascending: false })
    .limit(100)
  if (error) throw error
  const ids = [...new Set((bookings ?? []).map((b) => b.ride_id as number))]
  if (!ids.length) return []
  const { data, error: rideError } = await ctx.db.from("scheduled_rides").select(RIDE_COLUMNS).in("id", ids)
  if (rideError) throw rideError
  const rides = await hydrate(ctx, (data ?? []) as unknown as Row[], { withBookings: false })
  const active = (r: Ride) => r.myBooking && ACTIVE.includes(r.myBooking.status) && (r.status === "open" || r.status === "started")
  return rides.sort((a, b) => {
    if (active(a) !== active(b)) return active(a) ? -1 : 1
    return active(a) ? a.departAt.localeCompare(b.departAt) : b.departAt.localeCompare(a.departAt)
  })
}

export async function searchRides(ctx: MobilityCtx, q: SearchQuery): Promise<Ride[]> {
  const { data, error } = await ctx.db.rpc("search_rides", {
    p_from_lat: q.from.lat,
    p_from_lng: q.from.lng,
    p_to_lat: q.to.lat,
    p_to_lng: q.to.lng,
    p_date: q.date,
    p_seats: q.seats,
  })
  if (error) throw error
  const ids = ((data ?? []) as Row[]).map((r) => r.id as number)
  if (!ids.length) return []
  const { data: rows, error: rideError } = await ctx.db.from("scheduled_rides").select(RIDE_COLUMNS).in("id", ids).order("depart_at")
  if (rideError) throw rideError
  return hydrate(ctx, (rows ?? []) as unknown as Row[], { withBookings: false })
}

/** The approved pilot's vehicle and city, for quoting. Null with a reason when they can't offer rides. */
export async function pilotForRides(ctx: MobilityCtx): Promise<
  { ok: true; vehicleType: string; seats: number; cityId: number } | { ok: false; status: number; code: string; message: string }
> {
  const { data: p, error } = await ctx.db
    .from("pilot_profiles")
    .select("verification, active_vehicle_id, city_id")
    .eq("account_id", ctx.authUserId)
    .maybeSingle()
  if (error) throw error
  if (!p) return { ok: false, status: 403, code: "role_required", message: "Add the Pilot role first." }
  if (p.verification !== "approved") return { ok: false, status: 403, code: "pilot_not_approved", message: "Your pilot account is waiting for approval." }
  const { data: v } = p.active_vehicle_id
    ? await ctx.db.from("pilot_vehicles").select("vehicle_type, seats, status").eq("id", p.active_vehicle_id).maybeSingle()
    : { data: null }
  if (!v || v.status !== "approved") return { ok: false, status: 403, code: "vehicle_not_approved", message: "Your vehicle isn't approved yet." }
  let cityId = p.city_id as number | null
  if (!cityId) {
    const { data: a } = await ctx.db.from("accounts").select("city_id").eq("id", ctx.authUserId).maybeSingle()
    cityId = (a?.city_id as number | null) ?? null
  }
  if (!cityId) return { ok: false, status: 422, code: "invalid_city", message: "Choose your city in your profile first." }
  return { ok: true, vehicleType: v.vehicle_type, seats: v.seats, cityId }
}

/** The ride a booking belongs to, if the caller can see the booking (its passenger or the ride's pilot). */
export async function rideOfBooking(ctx: MobilityCtx, bookingId: number): Promise<number | null> {
  const { data, error } = await ctx.db.from("ride_bookings").select("ride_id").eq("id", bookingId).maybeSingle()
  if (error) throw error
  return (data?.ride_id as number | undefined) ?? null
}
