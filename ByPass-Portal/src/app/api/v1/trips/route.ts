import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { getFundingSourceRules } from "@/lib/data/dispatch-settings"
import { recordTripEvent } from "@/lib/trips/events"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import type { TripStatus } from "@/lib/supabase/database.types"
import { buildTripInsert, createTripSchema } from "@/lib/trips/create"
import { withoutTripMoney } from "@/lib/trips/trip-money"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const sp = req.nextUrl.searchParams
  const from = sp.get("from")
  const to = sp.get("to")
  const status = sp.get("status")
  const scope = sp.get("scope")
  // Dates and statuses go into PostgREST filter strings, so only well-formed values are accepted.
  const isDay = (v: string | null) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)))
  if (!isDay(from) || !isDay(to)) {
    return apiError("from and to must be yyyy-mm-dd dates.", 400, "invalid_request")
  }
  const KNOWN_STATUSES = ["pending", "started", "pickedUp", "dropping", "droppedOff", "completed", "cancelled"]
  if (status && status.split(",").some((s) => s.trim() && !KNOWN_STATUSES.includes(s.trim()))) {
    return apiError("status contains an unknown trip status.", 400, "invalid_request")
  }
  const driverIdParam = Number(sp.get("driverId")) || undefined
  const isDriverOnly = ctx.userType === "driver" && !ctx.canDispatch
  if (ctx.userType === "passenger") {
    return apiError("Forbidden: passengers cannot list trips here.", 403, "forbidden")
  }
  if (isDriverOnly && !ctx.driverId) {
    return apiError("Driver profile not found.", 403, "forbidden")
  }
  // Drivers only ever see their own trips; the open pool is /declined-trips.
  const unassignedOnly = !isDriverOnly && ["1", "true"].includes(sp.get("unassigned") ?? "")
  const driverId = unassignedOnly
    ? undefined
    : isDriverOnly
      ? (ctx.driverId as number)
      : driverIdParam ??
        (ctx.userType === "driver" && ctx.driverId ? ctx.driverId : undefined)
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit")) || 50))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)

  const TRIP_SELECT =
    "id, trip_number, unique_trip_number, order_index, destination_name, trip_date, trip_time_only, appointment_date, appointment_time_only, return_trip_date, return_trip_time_only, return_appointment_date, return_appointment_time_only, trip_status, trip_type, trip_way, space_type, wheel_chair, passenger_id, driver_id, funding_source, pick_up_address, drop_off_address, pickup_latlong, drop_latlong, location_verified_by_user, appt_completed, mileage, actual_time, signature_timestamp, pickup_comment, drop_off_comment, return_pickup_comment, return_drop_off_comment, authorization, charges_per_mile, fixed_charges, extra_passengers, pick_up_otp, return_pick_up_otp, created_at, passengers(*, users(id, name, mobile))"

  let query = ctx.supabase
    .from("trips")
    .select(TRIP_SELECT as "*", { count: "exact" })
    .eq("org_id", ctx.orgId)

  if (scope === "today") {
    const startDay = from || new Date().toISOString().slice(0, 10)
    const endDay =
      to ||
      new Date(new Date(`${startDay}T00:00:00Z`).getTime() + 86_400_000)
        .toISOString()
        .slice(0, 10)
    query = query
      .or(
        [
          `and(trip_date.gte.${startDay},trip_date.lt.${endDay})`,
          `and(appointment_date.gte.${startDay},appointment_date.lt.${endDay})`,
          `and(return_trip_date.gte.${startDay},return_trip_date.lt.${endDay})`,
          `and(return_appointment_date.gte.${startDay},return_appointment_date.lt.${endDay})`,
        ].join(",")
      )
      .order("order_index", { ascending: true })
  } else if (scope === "later") {
    const tomorrow =
      from ||
      new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
    query = query
      .or(
        [
          `trip_date.gte.${tomorrow}`,
          `appointment_date.gte.${tomorrow}`,
          `return_trip_date.gte.${tomorrow}`,
          `return_appointment_date.gte.${tomorrow}`,
        ].join(",")
      )
      .order("trip_date", { ascending: true })
  } else if (scope === "history") {
    query = query
      .order("trip_date", { ascending: false })
      .order("id", { ascending: false })
  } else {
    query = query
      .order("trip_date", { ascending: false })
      .order("trip_time_only", { ascending: true })
    if (from) query = query.gte("trip_date", from)
    if (to) query = query.lte("trip_date", to)
  }

  query = query.range(offset, offset + limit - 1)

  if (status) {
    const statuses = status
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean) as TripStatus[]
    if (statuses.length === 1) query = query.eq("trip_status", statuses[0])
    else if (statuses.length > 1) query = query.in("trip_status", statuses)
  }
  if (unassignedOnly) query = query.is("driver_id", null)
  else if (driverId) query = query.eq("driver_id", driverId)

  const { data, count, error } = await query
  if (error) return apiDbError(error, 500)

  // What the org is paid for a trip is office-only: drivers get their trips without it.
  const items = isDriverOnly ? withoutTripMoney(data ?? []) : (data ?? [])
  return apiOk({ items, limit, offset, total: count ?? (data?.length ?? 0) })
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  if (!ctx.canDispatch) {
    return apiError("Forbidden: dispatch write permission required.", 403, "forbidden")
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = createTripSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  if (v.fundingSourceId && !(v.authorization ?? "").trim()) {
    const source = (await getFundingSourceRules(ctx.supabase, ctx.orgId, [v.fundingSourceId])).get(v.fundingSourceId)
    if (source?.requiresAuthorization) {
      return apiError(`${source.name} requires an authorization number for every trip.`, 400, "authorization_required")
    }
  }

  const { data, error } = await ctx.supabase
    .from("trips")
    .insert(buildTripInsert(ctx.orgId, v) as never)
    .select("*")
    .single()

  if (error) return apiDbError(error, 400)
  await recordTripEvent(ctx.supabase, { orgId: ctx.orgId, tripId: (data as { id: number }).id, action: "created", userId: ctx.userId, source: "api" })
  return apiOk(data, 201)
}
