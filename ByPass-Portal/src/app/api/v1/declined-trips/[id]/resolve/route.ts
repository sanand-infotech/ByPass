import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { recordTripEvent } from "@/lib/trips/events"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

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

  if (rowFetchErr) return apiError(rowFetchErr.message, 500)
  if (!row || !row.trip_id) return apiError("Declined trip entry not found.", 404, "not_found")

  if (parsed.data.action === "assign") {
    const driverId = parsed.data.driverId
    const { data: trip, error: tErr } = await ctx.supabase
      .from("trips")
      .update({ trip_status: "pending", driver_id: driverId } as never)
      .eq("id", row.trip_id)
      .eq("org_id", ctx.orgId)
      .select("*")
      .single()

    if (tErr) return apiError(tErr.message, 400)
    await recordTripEvent(ctx.supabase, {
      orgId: ctx.orgId,
      tripId: row.trip_id,
      action: "assigned",
      userId: ctx.userId,
      source: "api",
      changes: [{ field: "driver_id", from: null, to: driverId }],
      note: "Declined trip given to another driver",
    })

    const { data: updatedRow, error: rErr } = await ctx.supabase
      .from("trips_cancelled_by_users")
      .update({ is_resolved: true, accepted_by: driverId } as never)
      .eq("id", declinedRowId)
      .eq("org_id", ctx.orgId)
      .select("*")
      .single()

    if (rErr) return apiError(rErr.message, 400)
    return apiOk({ declinedEntry: updatedRow, trip })
  }

  const { data: trip, error: tErr } = await ctx.supabase
    .from("trips")
    .update({ trip_status: "cancelled" } as never)
    .eq("id", row.trip_id)
    .eq("org_id", ctx.orgId)
    .select("*")
    .single()

  if (tErr) return apiError(tErr.message, 400)
  await recordTripEvent(ctx.supabase, {
    orgId: ctx.orgId,
    tripId: row.trip_id,
    action: "cancelled",
    userId: ctx.userId,
    source: "api",
    changes: [{ field: "trip_status", from: "pending", to: "cancelled" }],
    note: "Declined trip cancelled",
  })

  const { data: updatedRow, error: rErr } = await ctx.supabase
    .from("trips_cancelled_by_users")
    .update({ is_resolved: true } as never)
    .eq("id", declinedRowId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .single()

  if (rErr) return apiError(rErr.message, 400)
  return apiOk({ declinedEntry: updatedRow, trip })
}
