import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import {
  buildPullIdentifier,
  checkOdometerSequence,
  formatOdometer,
  parseOdometer,
} from "@/lib/shifts/odometer"
import { getOdometerNeighbours } from "@/lib/shifts/vehicle-odometer"
import { missingColumn, selectWithOptionalColumns } from "@/lib/supabase/optional-columns"

const logRunSchema = z.object({
  driverId: z.number().int().positive().optional(),
  pullType: z.enum(["pullIn", "pullOut"]),
  odometerReading: z.union([z.string().min(1), z.number()]),
  /** Vehicle the reading was taken in. Defaults to the vehicle assigned to the driver. */
  vehicleId: z.number().int().positive().optional(),
  time: z.string().optional(),
  uniqueIdentifier: z.string().optional(),
  latLon: z
    .union([
      z.string(),
      z.object({ lat: z.number(), lon: z.number() }),
    ])
    .nullable()
    .optional(),
  address: z.string().nullable().optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const staffDenied = denyStaffWithoutDriverAccess(ctx)
  if (staffDenied) return staffDenied
  const badDriverId = invalidIdParam(req.nextUrl.searchParams.get("driverId"))
  if (badDriverId) return badDriverId

  const sp = req.nextUrl.searchParams
  const from = sp.get("from")?.trim()
  const to = sp.get("to")?.trim()
  const driverIdParam = sp.get("driverId")
  const vehicleIdParam = Number(sp.get("vehicleId")) || null
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit")) || 100))

  const effectiveDriverId =
    ctx.userType === "driver"
      ? ctx.driverId
      : driverIdParam
        ? Number(driverIdParam)
        : null

  if (ctx.userType === "driver" && !effectiveDriverId) {
    return apiError("Driver profile not found for this account.", 404, "not_found")
  }

  const runSelect = async (columns: string) => {
    let query = ctx.supabase
      .from("pull_in_out_history")
      .select(columns)
      .eq("org_id", ctx.orgId)
      .order("time", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit)

    if (effectiveDriverId) query = query.eq("driver_id", effectiveDriverId)
    if (vehicleIdParam) query = query.eq("vehicle_id" as never, vehicleIdParam as never)
    if (from) {
      query = query.gte("time", from.includes("T") ? from : `${from}T00:00:00Z`)
    }
    if (to) {
      query = query.lt("time", to.includes("T") ? to : `${to}T23:59:59.999Z`)
    }
    return query
  }

  const baseCols = ["id", "created_at", "driver_id", "org_id", "odometer_reading", "pull_type", "unique_identifier", "time"]
  // Columns from later migrations are read only where they exist. Filtering by vehicle needs
  // vehicle_id, so it is required then.
  const { data, error } = await selectWithOptionalColumns(
    runSelect,
    vehicleIdParam ? [...baseCols, "vehicle_id"] : baseCols,
    vehicleIdParam ? ["lat_lon", "address"] : ["lat_lon", "address", "vehicle_id"]
  )
  if (error && vehicleIdParam && missingColumn(error) === "vehicle_id") {
    return apiError("Vehicle odometer tracking is not enabled in this database yet.", 501, "migration_required")
  }
  if (error) return apiDbError(error, 500)

  return apiOk({ items: data ?? [] })
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = logRunSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const targetDriverId =
    ctx.userType === "driver" ? ctx.driverId : v.driverId ?? ctx.driverId

  if (!targetDriverId) {
    return apiError("driverId is required.", 400, "invalid_request")
  }

  if (ctx.userType === "driver" && v.driverId && v.driverId !== ctx.driverId) {
    return apiError(
      "Forbidden: drivers can only log runs for themselves.",
      403,
      "forbidden"
    )
  }

  if (ctx.userType !== "driver" && !ctx.canManageDrivers && !ctx.canDispatch) {
    return apiError(
      "Forbidden: driver or dispatch permission required.",
      403,
      "forbidden"
    )
  }

  const odometer = parseOdometer(v.odometerReading)
  if (odometer == null) {
    return apiError(
      "odometerReading must be a non-negative number (e.g. 48210).",
      400,
      "invalid_odometer"
    )
  }

  const timestampMs = v.time ? Date.parse(v.time) : Date.now()
  if (Number.isNaN(timestampMs)) {
    return apiError("time must be a valid ISO timestamp.", 400, "invalid_time")
  }
  if (timestampMs > Date.now() + 5 * 60_000) {
    return apiError("time cannot be in the future.", 400, "invalid_time")
  }
  const timestamp = new Date(timestampMs).toISOString()

  const { data: driver } = await ctx.supabase
    .from("drivers")
    .select("id")
    .eq("id", targetDriverId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (!driver) {
    return apiError("Driver not found in this organisation.", 404, "not_found")
  }

  // --- Which vehicle was this reading taken in? -----------------------------------------------
  let vehicleId: number | null = null
  if (v.vehicleId) {
    const { data: vehicle } = await ctx.supabase
      .from("vehicles")
      .select("id, driver_id, in_active")
      .eq("id", v.vehicleId)
      .eq("org_id", ctx.orgId)
      .maybeSingle()
    if (!vehicle) return apiError("Vehicle not found in this organisation.", 404, "vehicle_not_found")
    if (vehicle.in_active) return apiError("Vehicle is inactive.", 409, "vehicle_inactive")
    if (ctx.userType === "driver" && vehicle.driver_id !== targetDriverId) {
      return apiError("This vehicle is not assigned to you.", 403, "vehicle_not_assigned")
    }
    vehicleId = vehicle.id
  } else {
    const { data: assigned, error: assignedErr } = await ctx.supabase
      .from("vehicles")
      .select("id")
      .eq("driver_id", targetDriverId)
      .eq("org_id", ctx.orgId)
      .or("in_active.is.null,in_active.eq.false")
      .limit(2)
    if (assignedErr) return apiDbError(assignedErr, 500)
    if ((assigned?.length ?? 0) > 1) {
      return apiError(
        "Several vehicles are assigned to this driver; pass vehicleId.",
        409,
        "vehicle_ambiguous"
      )
    }
    // No assignment: still keep the pull (legacy behaviour), just without odometer-by-vehicle checks.
    vehicleId = assigned?.[0]?.id ?? null
  }

  // --- A vehicle's odometer never goes backwards ------------------------------------------------
  if (vehicleId) {
    const near = await getOdometerNeighbours(ctx.supabase, ctx.orgId, vehicleId, timestamp)
    if (near.error && !/42883|pgrst202|does not exist/i.test(near.error)) {
      return apiError(near.error, 500)
    }
    const check = checkOdometerSequence({
      reading: odometer,
      previous: near.previous,
      next: near.next,
    })
    if (!check.ok) {
      return apiError(check.message, 409, check.code, {
        vehicleId,
        lastReading: check.conflictReading,
        lastReadingTime: check.conflictTime,
      })
    }
  }

  const latLonStr =
    v.latLon == null
      ? null
      : typeof v.latLon === "string"
        ? v.latLon
        : `${v.latLon.lat},${v.latLon.lon}`

  const odometerText = formatOdometer(odometer)
  const baseId = v.uniqueIdentifier || buildPullIdentifier(targetDriverId, v.pullType, timestamp)

  // Never overwrite an earlier record: the same key with different content gets a time suffix,
  // the same content (a client retry) is returned as-is.
  let uniqueId = baseId
  const { data: existing } = await ctx.supabase
    .from("pull_in_out_history")
    .select("*")
    .eq("unique_identifier", baseId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()
  if (existing) {
    const same =
      existing.driver_id === targetDriverId &&
      existing.pull_type === v.pullType &&
      existing.time != null &&
      Date.parse(existing.time) === timestampMs &&
      parseOdometer(existing.odometer_reading) === odometer
    if (same) return apiOk(existing, 200)
    uniqueId = buildPullIdentifier(targetDriverId, v.pullType, timestamp, true)
  }

  let includeAddress = v.address !== undefined
  let includeLatLon = true
  let includeVehicle = vehicleId !== null
  let run: unknown = null
  let error: { code?: string; message?: string } | null = null

  for (let attempt = 0; attempt < 4; attempt++) {
    const payload: Record<string, unknown> = {
      org_id: ctx.orgId,
      driver_id: targetDriverId,
      pull_type: v.pullType,
      odometer_reading: odometerText,
      time: timestamp,
      unique_identifier: uniqueId,
    }
    if (includeLatLon) payload.lat_lon = latLonStr
    if (includeAddress) payload.address = v.address ?? null
    if (includeVehicle) payload.vehicle_id = vehicleId

    const res = await ctx.supabase
      .from("pull_in_out_history")
      .insert(payload as never)
      .select("*")
      .single()
    run = res.data
    error = res.error
    if (!error) break

    // Duplicate (retry racing the first request): hand back the stored record.
    if (error.code === "23505") {
      const { data: dup } = await ctx.supabase
        .from("pull_in_out_history")
        .select("*")
        .eq("org_id", ctx.orgId)
        .eq("driver_id", targetDriverId)
        .eq("pull_type", v.pullType)
        .eq("time", timestamp)
        .limit(1)
        .maybeSingle()
      if (dup) return apiOk(dup, 200)
      break
    }
    // Older databases: drop just the optional column they lack rather than lose the pull.
    const missing = missingColumn(error)
    if (missing === "address" && includeAddress) includeAddress = false
    else if (missing === "lat_lon" && includeLatLon) includeLatLon = false
    else if (missing === "vehicle_id" && includeVehicle) includeVehicle = false
    else break
  }

  if (error) return apiDbError(error, 400)

  const driverPatch: Record<string, unknown> = {
    last_event: v.pullType === "pullOut" ? "Pull Out" : "Pull In",
  }
  if (v.pullType === "pullOut") {
    driverPatch.pull_out_time = timestamp
    driverPatch.on_break = false
  } else {
    driverPatch.pull_in_time = timestamp
  }
  if (latLonStr) driverPatch.last_location = latLonStr

  // The history row is the source of truth and is already saved; the driver summary is best-effort.
  const { error: patchError } = await ctx.supabase
    .from("drivers")
    .update(driverPatch as never)
    .eq("id", targetDriverId)
    .eq("org_id", ctx.orgId)
  if (patchError) console.error("[runs] driver summary update failed:", patchError.message)

  return apiOk(run, 201)
}
