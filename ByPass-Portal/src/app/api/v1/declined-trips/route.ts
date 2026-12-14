import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const sp = req.nextUrl.searchParams
  const from = sp.get("from")
  const to = sp.get("to")
  const unresolvedOnly = ["1", "true"].includes(sp.get("unresolved") ?? "")
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit")) || 50))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)

  let query = ctx.supabase
    .from("trips_cancelled_by_users")
    .select(
      "id, created_at, reason, is_resolved, cancelled_by, accepted_by, trip_id",
      { count: "exact" }
    )
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1)

  if (from) query = query.gte("created_at", `${from}T00:00:00`)
  if (to) query = query.lte("created_at", `${to}T23:59:59.999`)
  if (unresolvedOnly) query = query.eq("is_resolved", false)

  const { data: rows, count, error } = await query
  if (error) return apiError(error.message, 500)

  const tripIds = [...new Set((rows ?? []).map((r) => r.trip_id).filter((v): v is number => v != null))]
  const { data: trips } = tripIds.length
    ? await ctx.supabase
        .from("trips")
        .select(
          "id, trip_number, unique_trip_number, order_index, destination_name, trip_date, trip_time_only, appointment_date, appointment_time_only, return_trip_date, return_trip_time_only, return_appointment_date, return_appointment_time_only, pick_up_address, drop_off_address, pickup_latlong, drop_latlong, trip_status, trip_type, trip_way, space_type, wheel_chair, appt_completed, pickup_comment, drop_off_comment, return_pickup_comment, return_drop_off_comment, actual_time, mileage, extra_passengers, driver_id, passengers(*, users(id, name, mobile))" as "*"
        )
        .in("id", tripIds)
    : { data: [] }

  const tripMap = new Map((trips ?? []).map((t) => [t.id, t]))
  const items = (rows ?? []).map((r) => ({
    ...r,
    trip: r.trip_id ? tripMap.get(r.trip_id) ?? null : null,
  }))

  return apiOk({ items, limit, offset, total: count ?? items.length })
}
