import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, isStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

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

  if (error) return apiDbError(error, 500)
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

  // The office's internal note about the passenger is staff-only.
  const { comment, ...shared } = passenger
  return apiOk({
    ...shared,
    ...(isStaff(ctx) ? { comment } : {}),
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

  const { data: existing, error: existingErr } = await ctx.supabase
    .from("passengers")
    .select("id, uuid, dob, client_code, comment, is_active")
    .eq("id", passengerId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (existingErr) return apiDbError(existingErr, 500)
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
  // A passenger editing themself may change their name and address only. Date of birth, client code,
  // internal notes and activation are office-managed; email and mobile are sign-in identifiers.
  if (!ctx.canManagePassengers) {
    const officeOnly = (["mobile", "email", "dob", "clientCode", "comment", "isActive"] as const).filter((k) => v[k] !== undefined)
    if (officeOnly.length > 0) {
      return apiError(`Forbidden: ${officeOnly.join(", ")} can only be changed by the office.`, 403, "forbidden")
    }
  }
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

  // passengers first, then users; if users fails the passengers change is put back, so a failed request
  // never leaves half of an edit saved.
  if (Object.keys(passengerPatch).length > 0) {
    const { error: pErr } = await ctx.supabase
      .from("passengers")
      .update(passengerPatch as never)
      .eq("id", passengerId)
      .eq("org_id", ctx.orgId)
    if (pErr) return apiDbError(pErr, 400)
  }

  if (Object.keys(userPatch).length > 0 && existing.uuid) {
    const { error: uErr } = await ctx.supabase
      .from("users")
      .update(userPatch as never)
      .eq("uuid", existing.uuid)
      .eq("org_id", ctx.orgId)
    if (uErr) {
      if (Object.keys(passengerPatch).length > 0) {
        const previous: Record<string, unknown> = {}
        if ("dob" in passengerPatch) previous.dob = existing.dob
        if ("client_code" in passengerPatch) previous.client_code = existing.client_code
        if ("comment" in passengerPatch) previous.comment = existing.comment
        if ("is_active" in passengerPatch) previous.is_active = existing.is_active
        const { error: revertErr } = await ctx.supabase
          .from("passengers")
          .update(previous as never)
          .eq("id", passengerId)
          .eq("org_id", ctx.orgId)
        if (revertErr) console.error(`[passengers] reverting passenger ${passengerId} failed`, revertErr)
      }
      return apiDbError(uErr, 400)
    }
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

  const { comment: updatedComment, ...updatedShared } = updated ?? { comment: null }
  return apiOk({
    ...updatedShared,
    ...(isStaff(ctx) ? { comment: updatedComment } : {}),
    name: updatedUser?.name ?? null,
    email: updatedUser?.email ?? null,
    mobile: updatedUser?.mobile ?? null,
    address: updatedUser?.address ?? null,
  })
}
