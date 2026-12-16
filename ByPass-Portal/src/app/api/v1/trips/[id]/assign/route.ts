import { after, type NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { recordTripEvent } from "@/lib/trips/events"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { sendTripNotification } from "@/lib/services/notifications"
import { notifyDriverById } from "@/lib/services/trip-notify"

const assignSchema = z.object({
  driverId: z.number().int().positive().nullable(),
  notifyDriver: z.boolean().optional().default(false),
})

function randomOtp() {
  return String(1000 + Math.floor(Math.random() * 9000))
}

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  if (!ctx.canDispatch) {
    return apiError("Forbidden: dispatch write permission required.", 403, "forbidden")
  }

  const { id } = await params
  const tripId = Number(id)
  if (!tripId) return apiError("Invalid trip id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = assignSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const { driverId, notifyDriver } = parsed.data

  const { data: trip, error: fetchErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id, trip_number, trip_status, trip_type, pick_up_otp, return_pick_up_otp")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (fetchErr) return apiDbError(fetchErr, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (trip.trip_status === "completed" || trip.trip_status === "cancelled") {
    return apiError(
      `Cannot reassign a ${trip.trip_status} trip.`,
      400,
      "invalid_state"
    )
  }

  const updatePayload: Record<string, unknown> = {
    driver_id: driverId,
  }
  if (driverId) {
    updatePayload.pick_up_otp = trip.pick_up_otp || randomOtp()
    if (trip.trip_type === "round") {
      updatePayload.return_pick_up_otp = trip.return_pick_up_otp || randomOtp()
    }
  }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("trips")
    .update(updatePayload as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .single()

  if (updateErr) return apiDbError(updateErr, 400)

  if (trip.driver_id !== driverId) {
    await recordTripEvent(ctx.supabase, {
      orgId: ctx.orgId,
      tripId,
      action: driverId ? "assigned" : "unassigned",
      userId: ctx.userId,
      source: "api",
      changes: [{ field: "driver_id", from: trip.driver_id, to: driverId ?? null }],
    })
  }

  let notificationSent = false
  if (driverId && notifyDriver) {
    const { data: drv } = await ctx.supabase
      .from("drivers")
      .select("uuid")
      .eq("id", driverId)
      .eq("org_id", ctx.orgId)
      .maybeSingle()
    if (drv?.uuid) {
      const { data: u } = await ctx.supabase
        .from("users")
        .select("id")
        .eq("uuid", drv.uuid)
        .maybeSingle()
      if (u?.id) {
        const notifRes = await sendTripNotification({
          userId: u.id,
          title: "New Trip Assigned",
          message: `Trip #${trip.trip_number || tripId} has been assigned to you.`,
          tripId,
          userType: "driver",
          orgId: ctx.orgId,
          category: "trip_assigned",
        })
        notificationSent = notifRes.ok
      }
    }
  }

  const previousDriverId = trip.driver_id
  if (previousDriverId && previousDriverId !== driverId) {
    after(async () => {
      await notifyDriverById(
        ctx.supabase,
        ctx.orgId,
        previousDriverId,
        tripId,
        "Trip Reassigned",
        `Trip #${trip.trip_number || tripId} is no longer assigned to you.`
      )
    })
  }
  return apiOk({ trip: updated, notificationSent })
}
