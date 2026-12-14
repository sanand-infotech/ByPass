import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, isStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const patchPassengerSchema = z.object({
  name: z.string().min(1).optional(),
  mobile: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
  address: z.record(z.string(), z.unknown()).nullable().optional(),
  dob: z.string().nullable().optional(),
  clientCode: z.string().nullable().optional(),
  comment: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true })
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const passengerId = Number(id)
  if (!passengerId) return apiError("Invalid passenger id.", 400, "invalid_request")

  const { data: passenger, error } = await ctx.supabase
    .from("passengers")
    .select("id, uuid, dob, client_code, comment, is_active, org_id")
    .eq("id", passengerId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (error) return apiError(error.message, 500)
  if (!passenger) return apiError("Passenger not found.", 404, "not_found")
  if (!isStaff(ctx) && !(ctx.userType === "passenger" && passenger.uuid === ctx.userUuid)) {
    return apiError("Forbidden: staff access required.", 403, "forbidden")
  }

  const { data: user } = passenger.uuid
    ? await ctx.supabase
        .from("users")
        .select("id, uuid, name, email, mobile, address, is_active")
        .eq("uuid", passenger.uuid)
        .maybeSingle()
    : { data: null }

  return apiOk({
    ...passenger,
    name: user?.name ?? null,
    email: user?.email ?? null,
    mobile: user?.mobile ?? null,
    address: user?.address ?? null,
  })
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true })
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const passengerId = Number(id)
  if (!passengerId) return apiError("Invalid passenger id.", 400, "invalid_request")

  const { data: existing } = await ctx.supabase
    .from("passengers")
    .select("id, uuid")
    .eq("id", passengerId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (!existing) return apiError("Passenger not found.", 404, "not_found")

  const isSelf = ctx.userType === "passenger" && existing.uuid === ctx.userUuid
  if (!ctx.canManagePassengers && !isSelf) {
    return apiError(
      "Forbidden: passenger management permission required.",
      403,
      "forbidden"
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = patchPassengerSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const passengerPatch: Record<string, unknown> = {}
  const userPatch: Record<string, unknown> = {}

  if (v.dob !== undefined) passengerPatch.dob = v.dob
  if (v.clientCode !== undefined) passengerPatch.client_code = v.clientCode
  if (v.comment !== undefined) passengerPatch.comment = v.comment
  if (v.isActive !== undefined) {
    passengerPatch.is_active = v.isActive
    userPatch.is_active = v.isActive
  }

  if (v.name !== undefined) userPatch.name = v.name
  if (v.mobile !== undefined) userPatch.mobile = v.mobile
  if (v.email !== undefined) userPatch.email = v.email
  if (v.address !== undefined) userPatch.address = v.address

  if (Object.keys(passengerPatch).length === 0 && Object.keys(userPatch).length === 0) {
    return apiError("No updatable fields provided.", 400, "invalid_request")
  }

  if (Object.keys(userPatch).length > 0 && existing.uuid) {
    const { error: uErr } = await ctx.supabase
      .from("users")
      .update(userPatch as never)
      .eq("uuid", existing.uuid)
    if (uErr) return apiError(uErr.message, 400)
  }

  if (Object.keys(passengerPatch).length > 0) {
    const { error: pErr } = await ctx.supabase
      .from("passengers")
      .update(passengerPatch as never)
      .eq("id", passengerId)
      .eq("org_id", ctx.orgId)
    if (pErr) return apiError(pErr.message, 400)
  }

  const [{ data: updated }, { data: updatedUser }] = await Promise.all([
    ctx.supabase
      .from("passengers")
      .select("id, uuid, dob, client_code, comment, is_active, org_id")
      .eq("id", passengerId)
      .eq("org_id", ctx.orgId)
      .maybeSingle(),
    existing.uuid
      ? ctx.supabase
          .from("users")
          .select("name, email, mobile, address")
          .eq("uuid", existing.uuid)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  return apiOk({
    ...updated,
    name: updatedUser?.name ?? null,
    email: updatedUser?.email ?? null,
    mobile: updatedUser?.mobile ?? null,
    address: updatedUser?.address ?? null,
  })
}
