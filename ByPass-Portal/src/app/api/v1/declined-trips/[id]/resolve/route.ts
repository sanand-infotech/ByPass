import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { recordTripEvent } from "@/lib/trips/events"
import { randomOtp } from "@/lib/trips/create"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const resolveSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("assign"),
    driverId: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("cancel"),
  }),
])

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
  const declinedRowId = Number(id)
  if (!declinedRowId) return apiError("Invalid declined trip id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = resolveSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const { data: row, error: rowFetchErr } = await ctx.supabase
    .from("trips_cancelled_by_users")
    .select("id, trip_id, is_resolved")
    .eq("id", declinedRowId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (rowFetchErr) return apiDbError(rowFetchErr, 500)
  if (!row || !row.trip_id) return apiError("Declined trip entry not found.", 404, "not_found")
  if (row.is_resolved) return apiError("This declined trip was already handled.", 409, "already_resolved")
  const tripId = row.trip_id
  const action = parsed.data.action
  const driverId = action === "assign" ? parsed.data.driverId : null

  // Validate everything before changing anything.
  const [{ data: before, error: beforeErr }, driverRes] = await Promise.all([
    ctx.supabase
      .from("trips")
      .select("id, trip_status, driver_id, trip_type, pick_up_otp, return_pick_up_otp")
      .eq("id", tripId)
      .eq("org_id", ctx.orgId)
      .maybeSingle(),
    driverId
      ? ctx.supabase.from("drivers").select("id, is_inactive").eq("id", driverId).eq("org_id", ctx.orgId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (beforeErr) return apiDbError(beforeErr, 500)
  if (!before) return apiError("Trip not found.", 404, "not_found")
  if (before.trip_status === "completed") {
    return apiError("This trip is already completed.", 409, "invalid_state")
  }
  if (driverId) {
    if (driverRes.error) return apiDbError(driverRes.error, 500)
    if (!driverRes.data) return apiError("Driver not found in your organization.", 404, "not_found")
    if ((driverRes.data as { is_inactive: boolean | null }).is_inactive) {
      return apiError("That driver is inactive.", 409, "invalid_state")
    }
  }

  // Close the pool entry first and only if it is still open, so two dispatchers can't both resolve it.
  const { data: closedRow, error: closeErr } = await ctx.supabase
    .from("trips_cancelled_by_users")
    .update({ is_resolved: true, ...(driverId ? { accepted_by: driverId } : {}) } as never)
    .eq("id", declinedRowId)
    .eq("org_id", ctx.orgId)
    .eq("is_resolved", false)
    .select("*")
    .maybeSingle()
  if (closeErr) return apiDbError(closeErr, 400)
  if (!closedRow) return apiError("This declined trip was already handled.", 409, "already_resolved")

  const tripPatch: Record<string, unknown> =
    action === "assign"
      ? {
          trip_status: "pending",
          driver_id: driverId,
          pick_up_otp: before.pick_up_otp || randomOtp(),
          ...(before.trip_type === "round" ? { return_pick_up_otp: before.return_pick_up_otp || randomOtp() } : {}),
        }
      : { trip_status: "cancelled" }

  const { data: trip, error: tErr } = await ctx.supabase
    .from("trips")
    .update(tripPatch as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("trip_status", before.trip_status as never)
    .select("*")
    .maybeSingle()

  if (tErr || !trip) {
    // Reopen the pool entry so the trip isn't lost from the declined list.
    const { error: reopenErr } = await ctx.supabase
      .from("trips_cancelled_by_users")
      .update({ is_resolved: false, accepted_by: null } as never)
      .eq("id", declinedRowId)
      .eq("org_id", ctx.orgId)
    if (reopenErr) console.error(`[declined-trips] reopening entry ${declinedRowId} failed`, reopenErr)
    if (tErr) return apiDbError(tErr, 400)
    return apiError("The trip changed while you were resolving it. Reload and try again.", 409, "conflict")
  }

  await recordTripEvent(ctx.supabase, {
    orgId: ctx.orgId,
    tripId,
    action: action === "assign" ? "assigned" : "cancelled",
    userId: ctx.userId,
    source: "api",
    changes:
      action === "assign"
        ? [
            { field: "driver_id", from: before.driver_id, to: driverId },
            ...(before.trip_status !== "pending" ? [{ field: "trip_status", from: before.trip_status, to: "pending" }] : []),
          ]
        : [{ field: "trip_status", from: before.trip_status, to: "cancelled" }],
    note: action === "assign" ? "Declined trip given to another driver" : "Declined trip cancelled",
  })

  return apiOk({ declinedEntry: closedRow, trip })
}
