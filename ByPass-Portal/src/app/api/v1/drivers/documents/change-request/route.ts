import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { currentVehicleForDriver } from "@/lib/vehicles/assignments"
import { lookupVehicleDocument } from "@/lib/vehicles/paperwork-store"
import type { DocumentReviewStatus } from "@/lib/supabase/database.types"

const changeRequestSchema = z.object({
  driverId: z.number().int().positive().optional(),
  kind: z.enum(["profile_photo", "driving_licence", "national_id", "vehicle_registration"]),
  reason: z.string().trim().min(1).max(500),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * POST /api/v1/drivers/documents/change-request
 *
 * Requests a change on a verified (locked) document. Sets review_status to
 * `change_requested` so the driver can upload a replacement once an admin approves.
 *
 * Body: { kind, reason, driverId? }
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

  // Vehicle documents belong to the driver's current vehicle.
  let vehicleDoc: { id: number; review_status: DocumentReviewStatus } | null = null
  if (v.kind === "vehicle_registration") {
    const vehicleId = await currentVehicleForDriver(ctx.supabase, ctx.orgId, targetDriverId)
    const found = await lookupVehicleDocument(ctx.supabase, ctx.orgId, targetDriverId, vehicleId)
    if (found.own) vehicleDoc = { id: found.own.id, review_status: found.own.review_status as DocumentReviewStatus }
    else if (found.row && vehicleId != null && found.row.driver_id !== targetDriverId) {
      // Provided by an earlier driver of this vehicle: the new driver gets their own copy to replace.
      const { data: copy, error: copyError } = await ctx.supabase
        .from("driver_documents")
        .insert({
          org_id: ctx.orgId,
          driver_id: targetDriverId,
          vehicle_id: vehicleId,
          kind: v.kind,
          storage_path: found.row.storage_path,
          review_status: "submitted",
          review_note: v.reason,
        })
        .select("id, kind, review_status, review_note, updated_at")
        .single()
      if (copyError) return apiError(copyError.message, 400)
      return apiOk(copy)
    }
  }

  // Only verified docs can have a change requested.
  const fetched = await ctx.supabase
    .from("driver_documents")
    .select("id, review_status")
    .eq("org_id", ctx.orgId)
    .eq("driver_id", targetDriverId)
    .eq("kind", v.kind)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  const fetchError = fetched.error
  let existing = fetched.data

  if (fetchError) {
    if (isMissingTableError(fetchError)) {
      return apiError("Driver documents table is not set up yet.", 501, "not_enabled")
    }
    return apiError(fetchError.message, 500)
  }

  if (vehicleDoc) existing = vehicleDoc
  if (!existing) {
    return apiError("No document on file for this kind. Upload it first.", 404, "not_found")
  }

  if (existing.review_status !== "verified") {
    return apiError(
      "Change requests can only be submitted for verified documents.",
      409,
      "not_verified"
    )
  }

  const { data: updated, error: updateError } = await ctx.supabase
    .from("driver_documents")
    .update({
      review_status: "change_requested",
      review_note: v.reason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .select("id, kind, review_status, review_note, updated_at")
    .single()

  if (updateError) return apiError(updateError.message, 400)

  return apiOk(updated)
}
