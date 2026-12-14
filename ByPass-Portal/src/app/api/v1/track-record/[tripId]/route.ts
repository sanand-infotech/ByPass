import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const coordSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
})

const breadcrumbUploadSchema = z.union([
  coordSchema,
  z.object({
    points: z.array(coordSchema).min(1).max(200),
  }),
])

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ tripId: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { tripId } = await params
  const id = Number(tripId)
  if (!id) return apiError("Invalid tripId.", 400, "invalid_request")

  const [{ data: trip, error: tripErr }, { data: routes, error: routesErr }] =
    await Promise.all([
      ctx.supabase
        .from("trips")
        .select(
          "id, driver_id, trip_number, trip_date, trip_status, trip_type, pick_up_address, drop_off_address, pickup_latlong, drop_latlong, actual_time, mileage"
        )
        .eq("id", id)
        .eq("org_id", ctx.orgId)
        .maybeSingle(),
      ctx.supabase
        .from("trip_routes")
        .select("id, lat_lon, created_at")
        .eq("trip_id", id)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true }),
    ])

  if (tripErr) return apiError(tripErr.message, 500)
  if (routesErr) return apiError(routesErr.message, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (ctx.userType === "driver" && ctx.driverId && trip.driver_id !== ctx.driverId) {
    return apiError("Forbidden: trip is not assigned to this driver.", 403, "forbidden")
  }

  return apiOk({ trip, breadcrumbs: routes ?? [] })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ tripId: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId !== null
  if (!ctx.canDispatch && !isDriverSelf) {
    return apiError("Forbidden: driver or dispatch access required.", 403, "forbidden")
  }

  const { tripId } = await params
  const id = Number(tripId)
  if (!id) return apiError("Invalid tripId.", 400, "invalid_request")

  const { data: trip, error: tripErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id")
    .eq("id", id)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (tripErr) return apiError(tripErr.message, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (isDriverSelf && !ctx.canDispatch && trip.driver_id !== ctx.driverId) {
    return apiError("Forbidden: trip is not assigned to this driver.", 403, "forbidden")
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = breadcrumbUploadSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const points =
    "points" in parsed.data ? parsed.data.points : [parsed.data]

  const rows = points.map((pt) => ({
    trip_id: id,
    lat_lon: `${pt.lat},${pt.lon}`,
  }))

  const { data, error } = await ctx.supabase
    .from("trip_routes")
    .insert(rows as never)
    .select("id, lat_lon, created_at")

  if (error) return apiError(error.message, 400)
  return apiOk({ inserted: data?.length ?? rows.length, items: data ?? [] }, 201)
}
