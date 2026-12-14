import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { lookupVehicleDetails } from "@/lib/vehicles/paperwork-store"

const changeRequestSchema = z.object({
  driverId: z.number().int().positive().optional(),
  reason: z.string().trim().min(1).max(500),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * POST /api/v1/drivers/vehicle-details/change-request
 *
 * Requests a change on verified vehicle details. Sets review_status to
 * `change_requested` so the driver can re-submit once an admin approves.
 *
 * Body: { reason, driverId? }
 */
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

  const parsed = changeRequestSchema.safeParse(body)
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
      "Forbidden: drivers can only request changes for themselves.",
      403,
      "forbidden"
    )
  }

  const found = await lookupVehicleDetails(ctx.supabase, ctx.orgId, targetDriverId)
  if (found.error) {
    if (isMissingTableError(found.error)) {
      return apiError("Driver vehicle details table is not set up yet.", 501, "not_enabled")
    }
    return apiError(found.error.message, 500)
  }

  // The vehicle's paperwork was provided by an earlier driver: the new driver gets their own copy to
  // update. It goes to the office as a fresh submission; the vehicle keeps showing the verified one.
  if (!found.own && found.row && found.vehicleId != null && found.row.driver_id !== targetDriverId) {
    const r = found.row
    const { data: copy, error: copyError } = await ctx.supabase
      .from("driver_vehicle_details")
      .insert({
        org_id: ctx.orgId,
        driver_id: targetDriverId,
        vehicle_id: found.vehicleId,
        registration_number: r.registration_number,
        engine_number: r.engine_number,
        model: r.model,
        insurance_policy_number: r.insurance_policy_number,
        insurer: r.insurer,
        insurance_expiry: r.insurance_expiry,
        review_status: "submitted",
        review_note: v.reason,
      })
      .select("id, review_status, review_note, updated_at")
      .single()
    if (copyError) return apiError(copyError.message, 400)
    return apiOk(copy)
  }

  const existing = found.own
  if (!existing) {
    return apiError(
      "No vehicle details on file. Submit them first.",
      404,
      "not_found"
    )
  }

  if (existing.review_status !== "verified") {
    return apiError(
      "Change requests can only be submitted for verified vehicle details.",
      409,
      "not_verified"
    )
  }

  const { data: updated, error: updateError } = await ctx.supabase
    .from("driver_vehicle_details")
    .update({
      review_status: "change_requested",
      review_note: v.reason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .select("id, review_status, review_note, updated_at")
    .single()

  if (updateError) return apiError(updateError.message, 400)

  return apiOk(updated)
}
