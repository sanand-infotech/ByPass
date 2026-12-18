import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { firstIssue, profileSchema } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, loadMe, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Edits name, mobile, city, emergency contact or photo. Fields left out are unchanged. */
export async function PATCH(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const parsed = profileSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
  const v = parsed.data

  const { error } = await auth.ctx.db.rpc("update_profile", {
    p_name: v.name ?? null,
    p_mobile: v.mobile ?? null,
    p_city_id: v.cityId ?? null,
    p_emergency_name: v.emergencyName ?? null,
    p_emergency_phone: v.emergencyPhone ?? null,
    p_photo_path: v.photoPath ?? null,
  })
  if (error) return mobilityDbError(error)

  const me = await loadMe(auth.ctx)
  if ("error" in me) return mobilityDbError(me.error)
  return apiOk(me.data)
}
