import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { parseOdometer } from "@/lib/shifts/odometer"
import { getVehicleOdometerHistory } from "@/lib/shifts/vehicle-odometer"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Odometer history of ONE vehicle, across every driver that used it.
 * `lastReading` is what the next pull-out/pull-in on this vehicle starts from,
 * even if it was taken months ago by someone else.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const vehicleId = Number((await params).id)
  if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
    return apiError("Invalid vehicle id.", 400, "invalid_request")
  }

  const { data: vehicle, error: vehicleErr } = await ctx.supabase
    .from("vehicles")
    .select("id, name, license_plate, driver_id")
    .eq("id", vehicleId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()
  if (vehicleErr) return apiError(vehicleErr.message, 500)
  if (!vehicle) return apiError("Vehicle not found.", 404, "not_found")

  // Drivers may read the odometer of their own vehicle only.
  if (ctx.userType === "driver" && vehicle.driver_id !== ctx.driverId) {
    return apiError("This vehicle is not assigned to you.", 403, "vehicle_not_assigned")
  }

  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 50))
  const { items, error } = await getVehicleOdometerHistory(ctx.supabase, vehicleId, limit)
  if (error) {
    const text = `${error.code ?? ""} ${error.message}`.toLowerCase()
    if (text.includes("42883") || text.includes("pgrst202") || text.includes("does not exist")) {
      return apiError(
        "Vehicle odometer tracking is not enabled in this database yet.",
        501,
        "migration_required"
      )
    }
    return apiError(error.message, 500)
  }

  const last = items.find((r) => parseOdometer(r.odometer_reading) != null) ?? null
  return apiOk({
    vehicle: {
      id: vehicle.id,
      name: vehicle.name,
      licensePlate: vehicle.license_plate,
      assignedDriverId: vehicle.driver_id,
    },
    lastReading: last
      ? {
          odometer: parseOdometer(last.odometer_reading),
          time: last.time,
          pullType: last.pull_type,
          driverId: last.driver_id,
        }
      : null,
    items,
  })
}
