import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, isStaff } from "@/lib/api/auth"
import { recordVehicleAssignment } from "@/lib/vehicles/assignments"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const patchVehicleSchema = z.object({
  name: z.string().min(1).optional(),
  make: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  year: z.string().nullable().optional(),
  licensePlate: z.string().nullable().optional(),
  vin: z.string().nullable().optional(),
  expiration: z.string().nullable().optional(),
  capacityType: z.string().nullable().optional(),
  vehicleGroup: z.string().nullable().optional(),
  masVehicleType: z.string().nullable().optional(),
  smartphoneLogin: z.string().nullable().optional(),
  others: z.string().nullable().optional(),
  comment: z.string().nullable().optional(),
  logisticCare: z.string().nullable().optional(),
  driverId: z.number().int().positive().nullable().optional(),
  isInactive: z.boolean().optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const vehicleId = Number(id)
  if (!vehicleId) return apiError("Invalid vehicle id.", 400, "invalid_request")

  const { data, error } = await ctx.supabase
    .from("vehicles")
    .select("*")
    .eq("id", vehicleId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (error) return apiDbError(error, 500)
  if (!data) return apiError("Vehicle not found.", 404, "not_found")
  if (!isStaff(ctx) && !(ctx.userType === "driver" && ctx.driverId !== null && data.driver_id === ctx.driverId)) {
    return apiError("Forbidden: staff access required.", 403, "forbidden")
  }
  return apiOk(data)
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  if (!ctx.fullVehicle && !ctx.canDispatch) {
    return apiError(
      "Forbidden: vehicle management permission required.",
      403,
      "forbidden"
    )
  }

  const { id } = await params
  const vehicleId = Number(id)
  if (!vehicleId) return apiError("Invalid vehicle id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = patchVehicleSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const patch: Record<string, unknown> = {}
  if (v.name !== undefined) patch.name = v.name
  if (v.make !== undefined) patch.make = v.make
  if (v.model !== undefined) patch.model = v.model
  if (v.color !== undefined) patch.color = v.color
  if (v.year !== undefined) patch.year = v.year
  if (v.licensePlate !== undefined) patch.license_plate = v.licensePlate
  if (v.vin !== undefined) patch.vin = v.vin
  if (v.expiration !== undefined) patch.expiration = v.expiration
  if (v.capacityType !== undefined) patch.capacity_type = v.capacityType
  if (v.vehicleGroup !== undefined) patch.vehicle_group = v.vehicleGroup
  if (v.masVehicleType !== undefined) patch.mas_vehicle_type = v.masVehicleType
  if (v.smartphoneLogin !== undefined) patch.smartphone_login = v.smartphoneLogin
  if (v.others !== undefined) patch.others = v.others
  if (v.comment !== undefined) patch.comment = v.comment
  if (v.logisticCare !== undefined) patch.logistic_care = v.logisticCare
  if (v.driverId !== undefined) patch.driver_id = v.driverId
  if (v.isInactive !== undefined) patch.in_active = v.isInactive

  if (Object.keys(patch).length === 0) {
    return apiError("No updatable fields provided.", 400, "invalid_request")
  }

  // Previous driver, so a driver change lands in the vehicle's assignment history.
  const { data: before } =
    v.driverId !== undefined
      ? await ctx.supabase.from("vehicles").select("driver_id").eq("id", vehicleId).eq("org_id", ctx.orgId).maybeSingle()
      : { data: null }

  const { data, error } = await ctx.supabase
    .from("vehicles")
    .update(patch as never)
    .eq("id", vehicleId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .maybeSingle()

  if (error) return apiDbError(error, 400)
  if (!data) return apiError("Vehicle not found.", 404, "not_found")
  if (v.driverId !== undefined && before) {
    await recordVehicleAssignment(ctx.supabase, {
      orgId: ctx.orgId,
      vehicleId,
      fromDriverId: before.driver_id,
      toDriverId: v.driverId ?? null,
      userId: ctx.userId,
      source: "api",
    })
  }
  return apiOk(data)
}
