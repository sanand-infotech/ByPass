import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { updateProfileSchema } from "@/lib/passenger/rules"
import { authenticatePassenger, type PassengerCtx } from "@/lib/passenger/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Profile as the passenger app shows it. Admin-only fields (comment, client notes) stay out. */
async function loadProfile(ctx: PassengerCtx) {
  const [{ data: user }, { data: passenger }, { data: org }] = await Promise.all([
    ctx.supabase
      .from("users")
      .select("id, name, email, mobile, address, is_active")
      .eq("id", ctx.userId)
      .maybeSingle(),
    ctx.supabase
      .from("passengers")
      .select("id, dob, client_code, county, home_address, home_address_2, drop_off_address, drop_off_phone, is_active")
      .eq("id", ctx.passengerId)
      .eq("org_id", ctx.orgId)
      .maybeSingle(),
    ctx.supabase.from("org").select("id, org_name, logo").eq("id", ctx.orgId).maybeSingle(),
  ])
  return {
    user: user
      ? {
          id: user.id,
          name: user.name,
          email: user.email,
          mobile: user.mobile,
          address: user.address,
          isActive: user.is_active ?? true,
        }
      : null,
    passenger: passenger
      ? {
          id: passenger.id,
          dob: passenger.dob,
          clientCode: passenger.client_code,
          county: passenger.county,
          homeAddress: passenger.home_address,
          homeAddress2: passenger.home_address_2,
          dropOffAddress: passenger.drop_off_address,
          dropOffPhone: passenger.drop_off_phone,
          isActive: passenger.is_active,
        }
      : null,
    org: org ? { id: org.id, name: org.org_name, logo: org.logo } : { id: ctx.orgId },
  }
}

export async function GET(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  return apiOk(await loadProfile(auth.ctx))
}

/**
 * Passengers edit their name, address, saved places, drop-off phone and push token. Date of
 * birth, client code and county are managed by the office. Mobile and email changes go
 * through dispatch because they are sign-in identifiers.
 */
export async function PATCH(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = updateProfileSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }
  const v = parsed.data

  const userPatch: Record<string, unknown> = {}
  if (v.name !== undefined) userPatch.name = v.name
  if (v.address !== undefined) userPatch.address = v.address
  if (v.fcmToken !== undefined) userPatch.fcmToken = v.fcmToken

  const passengerPatch: Record<string, unknown> = {}
  if (v.homeAddress !== undefined) passengerPatch.home_address = v.homeAddress
  if (v.homeAddress2 !== undefined) passengerPatch.home_address_2 = v.homeAddress2
  if (v.dropOffAddress !== undefined) passengerPatch.drop_off_address = v.dropOffAddress
  if (v.dropOffPhone !== undefined) passengerPatch.drop_off_phone = v.dropOffPhone

  // passengers first, then users; a failed users update puts the passengers fields back.
  let previous: Record<string, unknown> | null = null
  if (Object.keys(passengerPatch).length > 0) {
    const { data: before, error: readErr } = await ctx.supabase
      .from("passengers")
      .select(Object.keys(passengerPatch).join(", ") as "*")
      .eq("id", ctx.passengerId)
      .eq("org_id", ctx.orgId)
      .maybeSingle()
    if (readErr) return apiDbError(readErr, 500)
    previous = (before as Record<string, unknown> | null) ?? null
    const { error } = await ctx.supabase
      .from("passengers")
      .update(passengerPatch as never)
      .eq("id", ctx.passengerId)
      .eq("org_id", ctx.orgId)
    if (error) return apiDbError(error, 400)
  }
  if (Object.keys(userPatch).length > 0) {
    const { data: changed, error } = await ctx.supabase
      .from("users")
      .update(userPatch as never)
      .eq("id", ctx.userId)
      .eq("org_id", ctx.orgId)
      .select("id")
    if (error || !changed || changed.length === 0) {
      if (previous) {
        const { error: revertErr } = await ctx.supabase
          .from("passengers")
          .update(previous as never)
          .eq("id", ctx.passengerId)
          .eq("org_id", ctx.orgId)
        if (revertErr) console.error(`[passenger/me] reverting passenger ${ctx.passengerId} failed`, revertErr)
      }
      return error ? apiDbError(error, 400) : apiError("Your profile couldn't be saved. Try again.", 409, "conflict")
    }
  }
  return apiOk(await loadProfile(ctx))
}
