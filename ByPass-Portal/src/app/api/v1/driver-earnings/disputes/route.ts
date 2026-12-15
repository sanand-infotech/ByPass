import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { confirmedLineFor } from "@/lib/payments/driver-requests"

const createDisputeSchema = z.object({
  tripId: z.number().int().positive(),
  driverId: z.number().int().positive().optional(),
  reason: z.string().min(1),
  details: z.string().nullable().optional(),
  reportedAmount: z.number().nonnegative(),
  reportedCurrency: z.string().default("INR"),
  reportedProfileId: z.number().int().positive().nullable().optional(),
  reportedProfileName: z.string().nullable().optional(),
  /** Accepted for older apps but ignored: the confirmed amount is read from the pay line. */
  confirmedAmount: z.number().nullable().optional(),
  confirmedRunItemId: z.number().int().positive().nullable().optional(),
  snapshot: z.record(z.string(), z.unknown()).optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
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

  const parsed = createDisputeSchema.safeParse(body)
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
      "Forbidden: drivers can only file payout disputes for themselves.",
      403,
      "forbidden"
    )
  }

  if (ctx.userType !== "driver" && !ctx.canDispatch && !ctx.canManageDrivers) {
    return apiError("Forbidden: driver or dispatch access required.", 403, "forbidden")
  }

  const { data: trip, error: tripErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id")
    .eq("id", v.tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (tripErr) return apiDbError(tripErr, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (trip.driver_id !== targetDriverId) {
    return apiError(
      ctx.userType === "driver" ? "Forbidden: drivers may only dispute trips assigned to them." : "That trip isn't assigned to this driver.",
      ctx.userType === "driver" ? 403 : 400,
      ctx.userType === "driver" ? "forbidden" : "invalid_request"
    )
  }

  // The "confirmed" amount is the settled line the driver was looking at, read from the database.
  let confirmed: { id: number; amount: number } | null = null
  if (v.confirmedRunItemId) {
    const { data: line } = await ctx.supabase
      .from("payment_run_items")
      .select("id, trip_id, driver_id, net_amount, paid_amount, is_paid")
      .eq("id", v.confirmedRunItemId)
      .eq("org_id", ctx.orgId)
      .maybeSingle()
    confirmed = confirmedLineFor(line as never, { driverId: targetDriverId, tripId: v.tripId })
  }

  const { data, error } = await ctx.supabase
    .from("trip_payout_disputes")
    .insert({
      org_id: ctx.orgId,
      trip_id: v.tripId,
      driver_id: targetDriverId,
      reason: v.reason,
      details: v.details ?? null,
      reported_amount: v.reportedAmount,
      reported_currency: v.reportedCurrency,
      reported_profile_id: v.reportedProfileId ?? null,
      reported_profile_name: v.reportedProfileName ?? null,
      confirmed_amount: confirmed?.amount ?? null,
      confirmed_run_item_id: confirmed?.id ?? null,
      snapshot: v.snapshot ?? {},
      status: "open",
    } as never)
    .select("*")
    .single()

  if (error) {
    if (error.code === "23505") {
      return apiError("A payout dispute is already open for this trip.", 409, "already_queried")
    }
    return apiDbError(error, 400)
  }
  return apiOk(data, 201)
}
