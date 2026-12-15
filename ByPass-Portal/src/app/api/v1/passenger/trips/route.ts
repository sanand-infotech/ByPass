import { after, type NextRequest } from "next/server"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import {
  bookTripSchema,
  buildPassengerBooking,
  leadTimeProblem,
  normalizeTime,
  scheduleProblem,
} from "@/lib/passenger/rules"
import {
  PASSENGER_TRIP_SELECT,
  activeDriverIds,
  authenticatePassenger,
  loadDriverCards,
  presentTrip,
  ruleConfigFor,
  shortName,
  todayIn,
  type PassengerTripRow,
} from "@/lib/passenger/server"
import { notifyRole } from "@/lib/services/trip-notify"
import { recordTripEvent } from "@/lib/trips/events"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const OPEN_STATUSES = ["pending", "started", "pickedUp", "dropping", "droppedOff"]
const ALL_STATUSES = [...OPEN_STATUSES, "completed", "cancelled"]

function maxOpenTrips(): number {
  const n = Number(process.env.PASSENGER_MAX_OPEN_TRIPS)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 20
}

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The passenger's own trips.
 * scope: today | upcoming (default) | active | past | all. Optional from/to (yyyy-mm-dd, on trip_date),
 * status (comma list), limit (max 100), offset.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const cfg = await ruleConfigFor(ctx)

  const sp = req.nextUrl.searchParams
  const scope = sp.get("scope") ?? "upcoming"
  if (!["today", "upcoming", "active", "past", "all"].includes(scope)) {
    return apiError("scope must be today, upcoming, active, past or all.", 400, "invalid_request")
  }
  const from = sp.get("from")
  const to = sp.get("to")
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) {
    return apiError("from and to must be yyyy-mm-dd.", 400, "invalid_request")
  }
  const statuses = (sp.get("status") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  if (statuses.some((s) => !ALL_STATUSES.includes(s))) {
    return apiError("status contains an unknown trip status.", 400, "invalid_request")
  }
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit")) || 30))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)
  const today = todayIn(cfg.timeZone)

  let query = ctx.supabase
    .from("trips")
    .select(PASSENGER_TRIP_SELECT as "*", { count: "exact" })
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)

  if (scope === "today") {
    query = query
      .or(
        [
          `trip_date.eq.${today}`,
          `appointment_date.eq.${today}`,
          `return_trip_date.eq.${today}`,
          `return_appointment_date.eq.${today}`,
        ].join(",")
      )
      .order("trip_time_only", { ascending: true })
  } else if (scope === "upcoming") {
    query = query
      .in("trip_status", OPEN_STATUSES as never)
      .or([`trip_date.gte.${today}`, `appointment_date.gte.${today}`, `return_trip_date.gte.${today}`].join(","))
      .order("trip_date", { ascending: true })
      .order("trip_time_only", { ascending: true })
  } else if (scope === "active") {
    query = query
      .in("trip_status", ["started", "pickedUp", "dropping", "droppedOff"] as never)
      .order("trip_date", { ascending: true })
  } else if (scope === "past") {
    query = query
      .or(`trip_status.in.(completed,cancelled),trip_date.lt.${today}`)
      .order("trip_date", { ascending: false })
      .order("id", { ascending: false })
  } else {
    query = query.order("trip_date", { ascending: false }).order("id", { ascending: false })
  }
  if (from) query = query.gte("trip_date", from)
  if (to) query = query.lte("trip_date", to)
  if (statuses.length === 1) query = query.eq("trip_status", statuses[0] as never)
  else if (statuses.length > 1) query = query.in("trip_status", statuses as never)
  query = query.range(offset, offset + limit - 1)

  const { data, count, error } = await query
  if (error) return apiDbError(error, 500)
  const rows = (data ?? []) as unknown as PassengerTripRow[]
  const cards = await loadDriverCards(
    ctx,
    rows.map((r) => r.driver_id).filter((id): id is number => id !== null),
    activeDriverIds(rows)
  )
  const nowMs = Date.now()
  return apiOk({
    items: rows.map((r) => presentTrip(r, cfg, cards, nowMs)),
    limit,
    offset,
    total: count ?? rows.length,
  })
}

/**
 * Book a trip. The passenger asks; dispatch assigns the driver, funding source and charges, so the
 * trip is created unassigned and pending. The pickup must be at least the booking lead time away.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const cfg = await ruleConfigFor(ctx)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = bookTripSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }
  const v = parsed.data
  const isRound = v.tripType === "round"

  const problem = scheduleProblem({
    tripDate: v.tripDate,
    tripTime: v.tripTime,
    appointmentDate: v.appointmentDate ?? v.tripDate,
    appointmentTime: v.appointmentTime,
    isRound,
    returnTripDate: v.returnTripDate,
    returnTripTime: v.returnTripTime,
    returnAppointmentDate: v.returnAppointmentDate ?? v.returnTripDate,
    returnAppointmentTime: v.returnAppointmentTime,
  })
  if (problem) return apiError(problem, 400, "invalid_schedule")
  const lead = leadTimeProblem(v.tripDate, v.tripTime, cfg, Date.now())
  if (lead) return apiError(lead, 400, "too_soon")

  // Guard against runaway clients: cap how many unfinished trips one passenger can hold.
  const { count: openCount } = await ctx.supabase
    .from("trips")
    .select("id", { count: "exact", head: true })
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .in("trip_status", ["pending", "started"] as never)
  if ((openCount ?? 0) >= maxOpenTrips()) {
    return apiError(
      "You have too many open trips. Cancel one or call dispatch.",
      409,
      "too_many_open_trips"
    )
  }

  // A repeated tap or retry must not book the same pickup twice.
  const pickupTime = normalizeTime(v.tripTime) as string
  const { data: duplicate } = await ctx.supabase
    .from("trips")
    .select("id, trip_number")
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .eq("trip_date", v.tripDate)
    .eq("trip_time_only", pickupTime)
    .neq("trip_status", "cancelled")
    .limit(1)
    .maybeSingle()
  if (duplicate) {
    return apiError(
      `You already have trip ${duplicate.trip_number ?? `#${duplicate.id}`} at that time.`,
      409,
      "duplicate_trip",
      { tripId: duplicate.id }
    )
  }

  const row = buildPassengerBooking(ctx.orgId, ctx.passengerId, v)
  const { data: created, error } = await ctx.supabase
    .from("trips")
    .insert(row as never)
    .select(PASSENGER_TRIP_SELECT as "*")
    .single()
  if (error) return apiDbError(error, 400)

  const trip = created as unknown as PassengerTripRow
  const who = shortName(ctx.name)
  after(async () => {
    await Promise.allSettled([
      recordTripEvent(ctx.supabase, {
        orgId: ctx.orgId,
        tripId: trip.id,
        action: "created",
        userId: ctx.userId,
        actorName: ctx.name,
        source: "api",
        note: "Requested by the passenger",
      }),
      notifyRole(
        ctx.orgId,
        "desktop",
        trip.id,
        "New Trip Request",
        `${who} requested trip ${trip.trip_number ?? `#${trip.id}`} on ${v.tripDate} at ${pickupTime.slice(0, 5)}. Assign a driver.`
      ),
    ])
  })
  return apiOk(presentTrip(trip, cfg, new Map()), 201)
}
