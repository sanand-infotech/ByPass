import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { isLegacySchema, lookupVehicleDetails } from "@/lib/vehicles/paperwork-store"

const saveVehicleSchema = z.object({
  driverId: z.number().int().positive().optional(),
  registrationNumber: z.string().trim().min(1).max(100),
  engineNumber: z.string().trim().min(1).max(100),
  model: z.string().trim().min(1).max(100),
  insurancePolicyNumber: z.string().trim().min(1).max(100),
  insurer: z.string().trim().max(100).optional().nullable(),
  insuranceExpiry: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "insuranceExpiry must be YYYY-MM-DD")
    .optional()
    .nullable(),
  changeReason: z.string().trim().max(500).optional().nullable(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * GET /api/v1/drivers/vehicle-details
 *
 * Returns the saved vehicle details for the authenticated driver (or ?driverId= for managers).
 */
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

  if (!targetDriverId) {
    // Managers without ?driverId=: newest paperwork in the organisation (unchanged behaviour).
    const { data, error } = await ctx.supabase
      .from("driver_vehicle_details")
      .select(
        "id, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, review_status, review_note, updated_at"
      )
      .eq("org_id", ctx.orgId)
      .order("created_at", { ascending: false })
      .limit(1)
    if (error) {
      if (isMissingTableError(error)) {
        return apiError("Driver vehicle details table is not set up yet.", 501, "not_enabled")
      }
      return apiDbError(error, 500)
    }
    return apiOk({ vehicle: data?.[0] ?? null })
  }

  // Paperwork belongs to the driver's current vehicle: their own row for it, else what the vehicle has on file.
  const found = await lookupVehicleDetails(ctx.supabase, ctx.orgId, targetDriverId)
  if (found.error) {
    if (isMissingTableError(found.error)) {
      return apiError("Driver vehicle details table is not set up yet.", 501, "not_enabled")
    }
    return apiDbError(found.error, 500)
  }
  return apiOk({ vehicle: found.row, vehicleId: found.vehicleId })
}

/**
 * POST /api/v1/drivers/vehicle-details
 *
 * Saves or replaces vehicle paperwork for a driver. Resets review_status to `submitted`.
 * Locked vehicle details (verified / change_requested) cannot be overwritten — the app
 * must call POST /api/v1/drivers/vehicle-details/change-request first.
 *
 * Body: { registrationNumber, engineNumber, model, insurancePolicyNumber, insurer?, insuranceExpiry?, driverId?, changeReason? }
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

  const parsed = saveVehicleSchema.safeParse(body)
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
      "Forbidden: drivers can only save vehicle details for themselves.",
      403,
      "forbidden"
    )
  }

  // The row this submission replaces: the driver's own paperwork for their current vehicle.
  const found = await lookupVehicleDetails(ctx.supabase, ctx.orgId, targetDriverId)
  if (found.error && !isMissingTableError(found.error)) {
    return apiDbError(found.error, 500)
  }

  const isLocked =
    found.own?.review_status === "verified" ||
    found.own?.review_status === "change_requested"
  if (isLocked) {
    return apiError(
      "Vehicle details are verified and locked. Request a change first, and wait for approval.",
      409,
      "vehicle_details_locked"
    )
  }

  const fields = {
    org_id: ctx.orgId,
    driver_id: targetDriverId,
    registration_number: v.registrationNumber,
    engine_number: v.engineNumber,
    model: v.model,
    insurance_policy_number: v.insurancePolicyNumber,
    insurer: v.insurer ?? null,
    insurance_expiry: v.insuranceExpiry ?? null,
    review_status: "submitted" as const,
    review_note: v.changeReason ?? null,
    updated_at: new Date().toISOString(),
  }
  const returning =
    "id, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, review_status, updated_at"

  // Saved against the vehicle (found.vehicleId); older databases keep one row per driver.
  let { data: saved, error: upsertError } = found.legacy
    ? { data: null, error: { code: "42P10", message: "legacy schema" } }
    : await ctx.supabase
        .from("driver_vehicle_details")
        .upsert({ ...fields, vehicle_id: found.vehicleId }, { onConflict: "org_id,driver_id,vehicle_id" })
        .select(returning)
        .single()
  if (isLegacySchema(upsertError)) {
    ;({ data: saved, error: upsertError } = await ctx.supabase
      .from("driver_vehicle_details")
      .upsert(fields, { onConflict: "org_id,driver_id" })
      .select(returning)
      .single())
  }

  if (upsertError) {
    if (isMissingTableError(upsertError)) {
      return apiError("Driver vehicle details table is not set up yet.", 501, "not_enabled")
    }
    return apiDbError(upsertError, 400)
  }

  return apiOk(saved, 201)
}
