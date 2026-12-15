import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { isMissingTableError, isUniqueViolationError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const createProfileRequestSchema = z.object({
  driverId: z.number().int().positive().optional(),
  field: z.enum(["name", "mobile", "alternate_phone", "email", "blood_group"]),
  currentValue: z.string().nullable().optional(),
  requestedValue: z.string().trim().min(1).max(200),
  reason: z.string().trim().max(500).nullable().optional(),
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

  let query = ctx.supabase
    .from("profile_change_requests")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (targetDriverId) query = query.eq("driver_id", targetDriverId)

  const { data, error } = await query
  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Profile change requests are not enabled yet.", 501, "not_enabled")
    }
    return apiDbError(error, 500)
  }

  return apiOk({ items: data ?? [] })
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

  const parsed = createProfileRequestSchema.safeParse(body)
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
      "Forbidden: drivers can only submit profile requests for themselves.",
      403,
      "forbidden"
    )
  }

  const { data, error } = await ctx.supabase
    .from("profile_change_requests")
    .insert({
      org_id: ctx.orgId,
      driver_id: targetDriverId,
      field: v.field,
      current_value: v.currentValue ?? null,
      requested_value: v.requestedValue,
      reason: v.reason ?? null,
    })
    .select("*")
    .single()

  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Profile change requests are not enabled yet.", 501, "not_enabled")
    }
    if (isUniqueViolationError(error)) {
      return apiError(
        "A change request for this field is already pending.",
        409,
        "already_pending"
      )
    }
    return apiDbError(error, 400)
  }

  return apiOk(data, 201)
}
