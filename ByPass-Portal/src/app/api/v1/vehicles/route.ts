import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyNonStaff } from "@/lib/api/auth"
import { recordVehicleAssignment } from "@/lib/vehicles/assignments"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const createVehicleSchema = z.object({
  name: z.string().min(1),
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
  isInactive: z.boolean().optional().default(false),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const denied = denyNonStaff(ctx)
  if (denied) return denied

  const { data, error } = await ctx.supabase
    .from("vehicles")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("id")

  if (error) return apiDbError(error, 500)
  return apiOk({ items: data ?? [] })
}

export async function POST(req: NextRequest) {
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

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = createVehicleSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const { data, error } = await ctx.supabase
    .from("vehicles")
    .insert({
      org_id: ctx.orgId,
      name: v.name,
      make: v.make ?? null,
      model: v.model ?? null,
      color: v.color ?? null,
      year: v.year ?? null,
      license_plate: v.licensePlate ?? null,
      vin: v.vin ?? null,
      expiration: v.expiration ?? null,
      capacity_type: v.capacityType ?? null,
      vehicle_group: v.vehicleGroup ?? null,
      mas_vehicle_type: v.masVehicleType ?? null,
      smartphone_login: v.smartphoneLogin ?? null,
      others: v.others ?? null,
      comment: v.comment ?? null,
      logistic_care: v.logisticCare ?? null,
      driver_id: v.driverId ?? null,
      in_active: v.isInactive,
    } as never)
    .select("*")
    .single()

  if (error) return apiDbError(error, 400)
  if (v.driverId) {
    await recordVehicleAssignment(ctx.supabase, {
      orgId: ctx.orgId,
      vehicleId: (data as { id: number }).id,
      fromDriverId: null,
      toDriverId: v.driverId,
      userId: ctx.userId,
      source: "api",
    })
  }
  return apiOk(data, 201)
}
