import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const patchMeSchema = z.object({
  fcmToken: z.string().nullable().optional(),
  signature: z.array(z.number().int().min(0).max(255)).optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true, allowMissingDriver: true })
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const [{ data: org }, { data: userProfile }, { data: driverRow }, { data: vehicles }] =
    await Promise.all([
      ctx.supabase
        .from("org")
        .select("id, org_name, logo")
        .eq("id", ctx.orgId)
        .maybeSingle(),
      ctx.supabase
        .from("users")
        .select("id, uuid, name, email, mobile, user_type, is_active, org_id, signature")
        .eq("id", ctx.userId)
        .maybeSingle(),
      ctx.driverId
        ? ctx.supabase
            .from("drivers")
            .select("*")
            .eq("id", ctx.driverId)
            .eq("org_id", ctx.orgId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      ctx.driverId
        ? ctx.supabase
            .from("vehicles")
            .select("*")
            .eq("driver_id", ctx.driverId)
            .eq("org_id", ctx.orgId)
        : Promise.resolve({ data: [] }),
    ])

  return apiOk({
    user: {
      id: ctx.userId,
      authUserId: ctx.authUserId,
      name: userProfile?.name ?? ctx.name,
      email: userProfile?.email ?? ctx.email,
      mobile: userProfile?.mobile ?? null,
      isActive: userProfile?.is_active ?? true,
      orgId: userProfile?.org_id ?? ctx.orgId,
      userType: ctx.userType,
      driverId: ctx.driverId,
      signature: userProfile?.signature ?? [],
      permissions: {
        fullDispatch: ctx.fullDispatch,
        fullDriver: ctx.fullDriver,
        fullVehicle: ctx.fullVehicle,
        fullPassenger: ctx.fullPassenger,
      },
      canDispatch: ctx.canDispatch,
      mustChangePassword: ctx.mustChangePassword,
    },
    driver: driverRow
      ? {
          ...driverRow,
          vehicles: vehicles ?? [],
        }
      : null,
    org: org ? { id: org.id, name: org.org_name, logo: org.logo } : { id: ctx.orgId },
  })
}

export async function PATCH(req: NextRequest) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true, allowMissingDriver: true })
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = patchMeSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const patch: Record<string, unknown> = {}
  if (v.fcmToken !== undefined) patch.fcmToken = v.fcmToken
  if (v.signature !== undefined) patch.signature = v.signature

  if (Object.keys(patch).length === 0) {
    return apiError("No updatable fields provided.", 400, "invalid_request")
  }

  const { data, error } = await ctx.supabase
    .from("users")
    .update(patch as never)
    .eq("id", ctx.userId)
    .select("id, uuid, name, email, mobile, user_type, is_active, org_id, signature, fcmToken")
    .single()

  if (error) return apiDbError(error, 400)
  return apiOk(data)
}
