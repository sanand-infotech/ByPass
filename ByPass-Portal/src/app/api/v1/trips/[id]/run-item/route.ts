import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * GET /api/v1/trips/:id/run-item
 *
 * Returns the settled `payment_run_items` ledger line and open payout disputes for a single trip.
 * Used by `TripEarningsDetailScreen` on the driver app to show the confirmed payout without
 * downloading the driver's entire earnings history.
 *
 * Access: the requesting driver must own the trip, or the caller must have dispatch / driver-manager
 * permission.
 *
 * Response:
 *   { runItem: PaymentRunItemsRow | null, disputes: TripPayoutDisputesRow[] }
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const tripId = Number(id)
  if (!tripId || !Number.isInteger(tripId)) {
    return apiError("Invalid trip id.", 400, "invalid_request")
  }

  // Confirm the trip belongs to this org and (for drivers) to themselves.
  const { data: trip, error: tripErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id, org_id")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (tripErr) return apiError(tripErr.message, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")

  if (
    ctx.userType === "driver" &&
    ctx.driverId !== null &&
    trip.driver_id !== null &&
    trip.driver_id !== ctx.driverId
  ) {
    return apiError("Forbidden: trip is assigned to another driver.", 403, "forbidden")
  }

  // For non-driver callers, require dispatch or driver-management permission.
  if (ctx.userType !== "driver" && !ctx.canDispatch && !ctx.canManageDrivers) {
    return apiError("Forbidden: dispatch or driver management permission required.", 403, "forbidden")
  }

  const driverIdFilter = ctx.userType === "driver" ? ctx.driverId : trip.driver_id

  const [{ data: items, error: itemsErr }, { data: disputes, error: dispErr }] =
    await Promise.all([
      (() => {
        let q = ctx.supabase
          .from("payment_run_items")
          .select(
            "id, payment_period_id, trip_id, driver_id, trip_date, profile_id, profile_name, profile_scope, distance_billed, distance_unit, billable_minutes, base_amount, distance_amount, time_amount, wait_amount, delay_amount, surcharge_amount, deadhead_amount, adjustment_amount, multiplier, gross_amount, deduction_amount, net_amount, paid_amount, is_paid, paid_at, payment_reference, currency"
          )
          .eq("org_id", ctx.orgId)
          .eq("trip_id", tripId)
          .order("id", { ascending: false })
          .limit(1)
        if (driverIdFilter) q = q.eq("driver_id", driverIdFilter)
        return q
      })(),
      ctx.supabase
        .from("trip_payout_disputes")
        .select(
          "id, trip_id, driver_id, reason, details, reported_amount, reported_currency, status, confirmed_amount, resolution_note, created_at"
        )
        .eq("org_id", ctx.orgId)
        .eq("trip_id", tripId)
        .order("created_at", { ascending: false }),
    ])

  if (itemsErr) return apiError(itemsErr.message, 500)
  if (dispErr) return apiError(dispErr.message, 500)

  return apiOk({
    runItem: items?.[0] ?? null,
    disputes: disputes ?? [],
  })
}
