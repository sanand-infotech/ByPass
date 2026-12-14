import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const createDisputeSchema = z.object({
  tripId: z.number().int().positive(),
  driverId: z.number().int().positive().optional(),
  reason: z.string().min(1),
  details: z.string().nullable().optional(),
  reportedAmount: z.number(),
  reportedCurrency: z.string().default("INR"),
  reportedProfileId: z.number().int().positive().nullable().optional(),
  reportedProfileName: z.string().nullable().optional(),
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

  const { data: trip } = await ctx.supabase
    .from("trips")
    .select("id, driver_id")
    .eq("id", v.tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (ctx.userType === "driver" && trip.driver_id !== targetDriverId) {
    return apiError(
      "Forbidden: drivers may only dispute trips assigned to them.",
      403,
      "forbidden"
    )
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
      confirmed_amount: v.confirmedAmount ?? null,
      confirmed_run_item_id: v.confirmedRunItemId ?? null,
      snapshot: v.snapshot ?? {},
      status: "open",
    } as never)
    .select("*")
    .single()

  if (error) {
    if (error.code === "23505") {
      return apiError("A payout dispute is already open for this trip.", 409, "already_queried")
    }
    return apiError(error.message, 400)
  }
  return apiOk(data, 201)
}
