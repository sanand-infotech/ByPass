import type { NextRequest } from "next/server"
import { z } from "zod"
import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { sendTripNotification } from "@/lib/services/notifications"
import { tripNotifyTarget } from "@/lib/services/trip-notify"

const tripNotificationSchema = z.object({
  userId: z.number().int().nonnegative(),
  title: z.string().min(1).max(120),
  message: z.string().min(1).max(500),
  tripId: z.number().int().nonnegative().nullable().optional(),
  userType: z.enum(["driver", "passenger", "desktop"]).optional().nullable(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Dispatch (admin or desktop with dispatch) may push to any user in its org, or
 * broadcast to a role with userId 0 plus userType. A driver may only push to the
 * passenger of a trip assigned to that driver (status updates such as "driver en
 * route"). Everything else is rejected; claim and decline alerts are sent by the
 * portal itself in /trips/:id/claim and /trips/:id/cancel.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId !== null
  if (!ctx.canDispatch && !isDriverSelf) {
    return apiError(
      "Forbidden: dispatch or driver permission required to send notifications.",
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
  const parsed = tripNotificationSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }
  const v = parsed.data
  const tripId = v.tripId ?? 0

  if (!ctx.canDispatch) {
    if (v.userId <= 0 || tripId <= 0 || (v.userType && v.userType !== "passenger")) {
      return apiError(
        "Forbidden: drivers can only notify the passenger of their own trip.",
        403,
        "forbidden"
      )
    }
    const target = await tripNotifyTarget(ctx.supabase, ctx.orgId, tripId)
    if (!target || target.driverId !== ctx.driverId || target.passengerUserId !== v.userId) {
      return apiError(
        "Forbidden: recipient is not the passenger of a trip assigned to you.",
        403,
        "forbidden"
      )
    }
  } else if (v.userId > 0) {
    const { data: recipient } = await ctx.supabase
      .from("users")
      .select("id")
      .eq("id", v.userId)
      .eq("org_id", ctx.orgId)
      .maybeSingle()
    if (!recipient) {
      return apiError("Recipient not found in your organization.", 404, "not_found")
    }
  } else if (!v.userType) {
    return apiError("userType is required when userId is 0 (broadcast).", 400, "invalid_payload")
  }

  const result = await sendTripNotification({
    userId: v.userId,
    title: v.title,
    message: v.message,
    tripId,
    userType: v.userType,
    orgId: ctx.orgId,
    // A driver's call is a trip status update for their passenger; dispatch sends office messages.
    category: ctx.canDispatch ? "messages" : "trip_progress",
  })
  if (!result.ok) {
    return apiError(result.error, 502, "notification_failed")
  }
  // sent is false when the organization turned this kind of notification off.
  return apiOk({ sent: result.skipped !== "category_disabled", ...(result.skipped ? { skipped: result.skipped } : {}) })
}
