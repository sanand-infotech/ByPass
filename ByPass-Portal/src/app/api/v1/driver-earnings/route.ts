import type { NextRequest } from "next/server"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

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

  const sp = req.nextUrl.searchParams
  const from = sp.get("from")?.trim()
  const to = sp.get("to")?.trim()
  const requestedDriverId = sp.get("driverId")
  const tripIdParam = sp.get("tripId")
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit")) || 200))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)

  const targetDriverId =
    ctx.userType === "driver"
      ? ctx.driverId
      : requestedDriverId
        ? Number(requestedDriverId)
        : null

  if (ctx.userType === "driver" && !targetDriverId) {
    return apiError("Driver profile not found for this account.", 404, "not_found")
  }

  if (ctx.userType !== "driver" && !ctx.canDispatch && !ctx.canManageDrivers) {
    return apiError(
      "Forbidden: dispatch or driver management permission required.",
      403,
      "forbidden"
    )
  }

  let itemsQuery = ctx.supabase
    .from("payment_run_items")
    .select(
      "id, payment_period_id, trip_id, driver_id, trip_date, profile_id, profile_name, profile_scope, distance_billed, distance_unit, billable_minutes, base_amount, distance_amount, time_amount, wait_amount, delay_amount, surcharge_amount, deadhead_amount, adjustment_amount, multiplier, gross_amount, deduction_amount, net_amount, paid_amount, is_paid, paid_at, payment_reference, currency"
    )
    .eq("org_id", ctx.orgId)
    .order("trip_date", { ascending: false })
    .range(offset, offset + limit - 1)

  let disputesQuery = ctx.supabase
    .from("trip_payout_disputes")
    .select(
      "id, trip_id, driver_id, reason, details, reported_amount, reported_currency, status, confirmed_amount, resolution_note, created_at"
    )
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (targetDriverId) {
    itemsQuery = itemsQuery.eq("driver_id", targetDriverId)
    disputesQuery = disputesQuery.eq("driver_id", targetDriverId)
  }
  if (tripIdParam) {
    const tripId = Number(tripIdParam)
    if (!Number.isInteger(tripId) || tripId <= 0) {
      return apiError("tripId must be a positive integer.", 400, "invalid_request")
    }
    itemsQuery = itemsQuery.eq("trip_id", tripId)
    disputesQuery = disputesQuery.eq("trip_id", tripId)
  }
  if (from) itemsQuery = itemsQuery.gte("trip_date", from)
  if (to) itemsQuery = itemsQuery.lte("trip_date", to)

  const [{ data: items, error: itemsErr }, { data: disputes, error: dispErr }] =
    await Promise.all([itemsQuery, disputesQuery])

  if (itemsErr) return apiDbError(itemsErr, 500)
  if (dispErr) return apiDbError(dispErr, 500)

  const rows = items ?? []
  const totals = rows.reduce(
    (acc, row) => {
      acc.gross += Number(row.gross_amount ?? 0)
      acc.net += Number(row.net_amount ?? 0)
      acc.paid += Number(row.paid_amount ?? 0)
      acc.unpaid += row.is_paid ? 0 : Number(row.net_amount ?? 0)
      if (!acc.currency && row.currency) acc.currency = row.currency
      return acc
    },
    { gross: 0, net: 0, paid: 0, unpaid: 0, currency: "INR" }
  )

  return apiOk({
    driverId: targetDriverId,
    totals,
    items: rows,
    disputes: disputes ?? [],
  })
}
