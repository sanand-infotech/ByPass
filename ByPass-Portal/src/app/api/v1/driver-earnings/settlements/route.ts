import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { isMissingTableError, isUniqueViolationError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { checkEarlySettlement, type RequestRunItem, type RequestTrip } from "@/lib/payments/driver-requests"

const createEarlySettlementSchema = z.object({
  driverId: z.number().int().positive().optional(),
  scope: z.enum(["selected_trips", "week_to_date"]),
  tripIds: z.array(z.number().int().positive()).min(1).max(200),
  requestedAmount: z.number().nonnegative(),
  currency: z.string().default("INR"),
  note: z.string().nullable().optional(),
  snapshot: z.record(z.string(), z.unknown()).optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const staffDenied = denyStaffWithoutDriverAccess(ctx)
  if (staffDenied) return staffDenied
  const badDriverId = invalidIdParam(req.nextUrl.searchParams.get("driverId"))
  if (badDriverId) return badDriverId

  const requestedDriverId = req.nextUrl.searchParams.get("driverId")
  const targetDriverId =
    ctx.userType === "driver"
      ? ctx.driverId
      : requestedDriverId
        ? Number(requestedDriverId)
        : null

  if (ctx.userType === "driver" && !targetDriverId) {
    return apiError("Driver profile not found for this account.", 404, "not_found")
  }

  const { data: settings, error: settingsErr } = await ctx.supabase
    .from("payment_settings")
    .select("*")
    .eq("org_id", ctx.orgId)
    .limit(1)
    .maybeSingle()

  if (settingsErr && !isMissingTableError(settingsErr)) {
    return apiDbError(settingsErr, 500)
  }

  let reqQuery = ctx.supabase
    .from("early_settlement_requests")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (targetDriverId) reqQuery = reqQuery.eq("driver_id", targetDriverId)

  const { data: requests, error: reqErr } = await reqQuery
  if (reqErr) {
    if (isMissingTableError(reqErr)) {
      return apiOk({
        schedule: settings ?? null,
        earlySettlementEnabled: false,
        earlyRequests: [],
      })
    }
    return apiDbError(reqErr, 500)
  }

  return apiOk({
    schedule: settings ?? null,
    earlySettlementEnabled: true,
    earlyRequests: requests ?? [],
  })
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = createEarlySettlementSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const targetDriverId =
    ctx.userType === "driver" ? ctx.driverId : v.driverId ?? ctx.driverId

  if (!targetDriverId) {
    return apiError("driverId is required.", 400, "invalid_request")
  }
  if (ctx.userType === "driver" && v.driverId && v.driverId !== ctx.driverId) {
    return apiError(
      "Forbidden: drivers can only request early settlement for themselves.",
      403,
      "forbidden"
    )
  }
  if (ctx.userType !== "driver" && !ctx.canDispatch && !ctx.canManageDrivers) {
    return apiError("Forbidden: driver or dispatch access required.", 403, "forbidden")
  }

  // The app shows amounts; the server checks the trips and recomputes what it can from the pay lines.
  const [tripsRes, itemsRes] = await Promise.all([
    ctx.supabase.from("trips").select("id, driver_id, trip_status").eq("org_id", ctx.orgId).in("id", v.tripIds),
    ctx.supabase
      .from("payment_run_items")
      .select("trip_id, driver_id, net_amount, paid_amount, is_paid")
      .eq("org_id", ctx.orgId)
      .eq("driver_id", targetDriverId)
      .in("trip_id", v.tripIds),
  ])
  if (tripsRes.error) return apiDbError(tripsRes.error, 500)
  // A database without payment_run_items yet simply has no pay lines: every trip is an estimate.
  if (itemsRes.error && !isMissingTableError(itemsRes.error)) return apiDbError(itemsRes.error, 500)
  const checked = checkEarlySettlement({
    driverId: targetDriverId,
    tripIds: v.tripIds,
    requestedAmount: v.requestedAmount,
    trips: (tripsRes.data ?? []) as RequestTrip[],
    runItems: (itemsRes.data ?? []) as RequestRunItem[],
  })
  if (!checked.ok) return apiError(checked.error, checked.status, checked.code)

  const { data, error } = await ctx.supabase
    .from("early_settlement_requests")
    .insert({
      org_id: ctx.orgId,
      driver_id: targetDriverId,
      scope: v.scope,
      trip_ids: v.tripIds,
      requested_amount: checked.amount,
      currency: v.currency,
      note: v.note ?? null,
      snapshot: {
        ...(v.snapshot ?? {}),
        // What the server could confirm, for the office reviewing the request.
        server_check: {
          verified: checked.verified,
          outstanding_by_trip: checked.outstanding,
          estimated_trip_ids: checked.estimatedTripIds,
          driver_requested_amount: v.requestedAmount,
        },
      } as never,
    })
    .select("*")
    .single()

  if (error) {
    if (isMissingTableError(error)) {
      return apiError(
        "Early settlement is not enabled for this organization yet.",
        501,
        "not_enabled"
      )
    }
    if (isUniqueViolationError(error)) {
      return apiError(
        "One or more of these trips already has an open early settlement request.",
        409,
        "already_requested"
      )
    }
    return apiDbError(error, 400)
  }

  return apiOk(data, 201)
}
