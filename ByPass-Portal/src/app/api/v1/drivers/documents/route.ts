import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { currentVehicleForDriver } from "@/lib/vehicles/assignments"
import { isLegacySchema, lookupVehicleDetails, lookupVehicleDocument } from "@/lib/vehicles/paperwork-store"
import type { DriverDocumentKind } from "@/lib/supabase/database.types"

// Storage bucket for driver document images.
const DOCUMENTS_BUCKET = "driver-documents"

// Max PNG size accepted from the app (5 MB).
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const VALID_KINDS: DriverDocumentKind[] = [
  "profile_photo",
  "driving_licence",
  "national_id",
  "vehicle_registration",
]

const uploadDocumentSchema = z.object({
  driverId: z.number().int().positive().optional(),
  kind: z.enum(["profile_photo", "driving_licence", "national_id", "vehicle_registration"]),
  pngBase64: z.string().min(1),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * GET /api/v1/drivers/documents
 *
 * Returns the authenticated driver's (or a specified driver's) document review statuses.
 * Drivers see only their own documents; managers can pass ?driverId=<n>.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const staffDenied = denyStaffWithoutDriverAccess(ctx)
  if (staffDenied) return staffDenied
  const badDriverId = invalidIdParam(req.nextUrl.searchParams.get("driverId"))
  if (badDriverId) return badDriverId
  // Documents are per driver: without ?driverId= the newest-per-kind view would mix drivers together.
  if (ctx.userType !== "driver" && !req.nextUrl.searchParams.get("driverId")) {
    return apiError("driverId is required.", 400, "invalid_request")
  }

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

  let docsQuery = ctx.supabase
    .from("driver_documents")
    .select("id, kind, storage_path, review_status, reviewed_at, review_note, created_at, updated_at")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })

  if (targetDriverId) docsQuery = docsQuery.eq("driver_id", targetDriverId)

  let vehicleQuery = ctx.supabase
    .from("driver_vehicle_details")
    .select(
      "id, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, review_status, review_note, updated_at"
    )
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(1)

  if (targetDriverId) vehicleQuery = vehicleQuery.eq("driver_id", targetDriverId)

  const [{ data: docs, error: docsError }, { data: vehicle, error: vehicleError }] =
    await Promise.all([docsQuery, vehicleQuery])

  if (docsError) {
    if (isMissingTableError(docsError)) {
      return apiError("Driver documents table is not set up yet.", 501, "not_enabled")
    }
    return apiDbError(docsError, 500)
  }

  if (vehicleError && !isMissingTableError(vehicleError)) {
    return apiDbError(vehicleError, 500)
  }

  // Build a map of kind → latest doc record (most-recent first from DB).
  const reviewsByKind: Record<string, object> = {}
  for (const doc of docs ?? []) {
    if (!reviewsByKind[doc.kind]) reviewsByKind[doc.kind] = doc
  }

  // Vehicle paperwork belongs to the driver's current vehicle, not to the driver.
  let vehicleDetails: object | null = vehicle?.[0] ?? null
  if (targetDriverId) {
    const details = await lookupVehicleDetails(ctx.supabase, ctx.orgId, targetDriverId)
    if (!details.error && !details.legacy) {
      vehicleDetails = details.row
      const regDoc = await lookupVehicleDocument(ctx.supabase, ctx.orgId, targetDriverId, details.vehicleId)
      if (regDoc.row) reviewsByKind.vehicle_registration = regDoc.row
      else if (details.vehicleId != null) delete reviewsByKind.vehicle_registration
    }
  }

  // Ensure every known kind appears in the response (Missing = not in DB).
  const reviews: Record<string, object | null> = {}
  for (const kind of VALID_KINDS) {
    reviews[kind] = reviewsByKind[kind] ?? null
  }

  return apiOk({
    reviews,
    vehicle: vehicleDetails,
  })
}

/**
 * POST /api/v1/drivers/documents
 *
 * Uploads a document image for a driver. The PNG is base64-encoded and stored in the
 * `driver-documents` Supabase Storage bucket. The review record is upserted in
 * `driver_documents` with status `submitted`.
 *
 * Body: { kind, pngBase64, driverId? }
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

  const parsed = uploadDocumentSchema.safeParse(body)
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
      "Forbidden: drivers can only upload documents for themselves.",
      403,
      "forbidden"
    )
  }

  // Decode and validate the image.
  const bytes = Buffer.from(v.pngBase64, "base64")
  if (bytes.length === 0) {
    return apiError("Image payload is empty.", 400, "invalid_payload")
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    return apiError(
      `Image too large. Maximum size is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
      400,
      "payload_too_large"
    )
  }

  // A vehicle document belongs to the driver's current vehicle; personal documents to the driver.
  const vehicleId = v.kind === "vehicle_registration" ? await currentVehicleForDriver(ctx.supabase, ctx.orgId, targetDriverId) : null

  // Check if there's an existing doc record — locked docs can't be overwritten.
  let { data: existing, error: fetchError } = await ctx.supabase
    .from("driver_documents")
    .select("id, review_status")
    .eq("org_id", ctx.orgId)
    .eq("driver_id", targetDriverId)
    .eq("kind", v.kind)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (v.kind === "vehicle_registration" && !fetchError) {
    const forVehicle = await ctx.supabase
      .from("driver_documents")
      .select("id, review_status")
      .eq("org_id", ctx.orgId)
      .eq("driver_id", targetDriverId)
      .eq("kind", v.kind)
      .filter("vehicle_id", vehicleId == null ? "is" : "eq", vehicleId == null ? null : String(vehicleId))
      .limit(1)
      .maybeSingle()
    if (!isLegacySchema(forVehicle.error)) ({ data: existing, error: fetchError } = forVehicle)
  }

  if (fetchError && !isMissingTableError(fetchError)) {
    return apiDbError(fetchError, 500)
  }

  const isLocked =
    existing?.review_status === "verified" ||
    existing?.review_status === "change_requested"
  if (isLocked) {
    return apiError(
      "This document is verified and locked. Request a change first, and wait for approval.",
      409,
      "document_locked"
    )
  }

  // Store image in Supabase Storage.
  const storagePath = `orgs/${ctx.orgId}/drivers/${targetDriverId}/${v.kind}_${Date.now()}.png`
  const { error: storageError } = await ctx.supabase.storage
    .from(DOCUMENTS_BUCKET)
    .upload(storagePath, bytes, {
      contentType: "image/png",
      upsert: false,
    })

  if (storageError) {
    return apiDbError(storageError, 400, "storage_error")
  }

  // Upsert the review record: one per driver, kind and vehicle (vehicle only for vehicle documents).
  const record = {
    org_id: ctx.orgId,
    driver_id: targetDriverId,
    kind: v.kind,
    storage_path: storagePath,
    review_status: "submitted" as const,
    updated_at: new Date().toISOString(),
  }
  const returning = "id, kind, storage_path, review_status, created_at, updated_at"
  let { data: doc, error: dbError } = await ctx.supabase
    .from("driver_documents")
    .upsert({ ...record, vehicle_id: vehicleId }, { onConflict: "org_id,driver_id,kind,vehicle_id" })
    .select(returning)
    .single()
  if (isLegacySchema(dbError)) {
    // Database without the vehicle_id migration: the old one-per-driver key.
    ;({ data: doc, error: dbError } = await ctx.supabase
      .from("driver_documents")
      .upsert(record, { onConflict: "org_id,driver_id,kind" })
      .select(returning)
      .single())
  }

  if (dbError) {
    if (isMissingTableError(dbError)) {
      // Clean up the uploaded file so storage doesn't accumulate orphans.
      await ctx.supabase.storage.from(DOCUMENTS_BUCKET).remove([storagePath])
      return apiError("Driver documents table is not set up yet.", 501, "not_enabled")
    }
    await ctx.supabase.storage.from(DOCUMENTS_BUCKET).remove([storagePath])
    return apiDbError(dbError, 400)
  }

  return apiOk(doc, 201)
}
