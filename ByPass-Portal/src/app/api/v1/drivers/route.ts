import type { NextRequest } from "next/server"

import { authenticateRestRequest, denyNonStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const denied = denyNonStaff(ctx)
  if (denied) return denied

  const { data: drivers, error } = await ctx.supabase
    .from("drivers")
    .select(
      "id, uuid, license_no, license_expiry_date, on_break, is_inactive, last_event, next_event, last_location, speed"
    )
    .eq("org_id", ctx.orgId)
    .order("id")

  if (error) return apiError(error.message, 500)

  const uuids = (drivers ?? [])
    .map((d) => d.uuid)
    .filter((u): u is string => Boolean(u))

  const [{ data: users }, { data: vehicles }] = await Promise.all([
    uuids.length
      ? ctx.supabase
          .from("users")
          .select("id, uuid, name, email, mobile")
          .in("uuid", uuids)
      : Promise.resolve({ data: [] }),
    ctx.supabase
      .from("vehicles")
      .select("id, name, license_plate, driver_id, in_active")
      .eq("org_id", ctx.orgId),
  ])

  const userByUuid = new Map((users ?? []).map((u) => [u.uuid, u]))
  const vehicleByDriverId = new Map<number, unknown>()
  for (const v of vehicles ?? []) {
    if (v.driver_id != null) vehicleByDriverId.set(v.driver_id, v)
  }

  const items = (drivers ?? []).map((d) => ({
    ...d,
    user: d.uuid ? userByUuid.get(d.uuid) ?? null : null,
    vehicle: vehicleByDriverId.get(d.id) ?? null,
  }))

  return apiOk({ items })
}
