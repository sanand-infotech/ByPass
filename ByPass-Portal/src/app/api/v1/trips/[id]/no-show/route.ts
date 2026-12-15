import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { applyNoShow } from "@/lib/trips/no-show"

const noShowSchema = z.object({
  /** What the driver saw, e.g. "Waited 10 min, no answer at the door". */
  note: z.string().trim().max(500).optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * POST /api/v1/trips/:id/no-show — the passenger wasn't there. The assigned driver
 * (or dispatch) marks the trip a no-show: it is cancelled with no_show_at set, and
 * the return leg too when the org's Dispatch rules auto-cancel it. Same rules and
 * trip history entry as Mark no-show in the portal.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId !== null
  if (!ctx.canDispatch && !isDriverSelf) {
    return apiError("Forbidden: dispatch or driver access required.", 403, "forbidden")
  }

  const { id } = await params
  const tripId = Number(id)
  if (!Number.isInteger(tripId) || tripId <= 0) return apiError("Invalid trip id.", 400, "invalid_request")

  let body: unknown = {}
  try {
    const raw = await req.text()
    if (raw.trim()) body = JSON.parse(raw)
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = noShowSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  const { data: trip, error: fetchErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id, trip_status, trip_type, appt_completed")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()
  if (fetchErr) return apiDbError(fetchErr, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (isDriverSelf && !ctx.canDispatch && trip.driver_id !== ctx.driverId) {
    return apiError("Forbidden: trip is not assigned to this driver.", 403, "forbidden")
  }

  const fromDriver = isDriverSelf && !ctx.canDispatch
  const result = await applyNoShow(ctx.supabase, ctx.orgId, trip, {
    userId: ctx.userId,
    source: "api",
    note: [fromDriver ? "Marked by the driver" : null, parsed.data.note || null].filter(Boolean).join(": ") || null,
  })
  if (!result.ok) return apiError(result.error, result.code === "invalid_state" ? 409 : 400, result.code)

  return apiOk({ tripId, tripStatus: "cancelled", noShow: true, returnCancelled: result.returnCancelled })
}
