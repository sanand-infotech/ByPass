import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, isStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const patchDriverSchema = z.object({
  licenseNo: z.string().nullable().optional(),
  licenseClass: z.string().nullable().optional(),
  licenseIssueDate: z.string().nullable().optional(),
  licenseExpiryDate: z.string().nullable().optional(),
  emergencyContactName: z.string().nullable().optional(),
  emergencyContactNumber: z.string().nullable().optional(),
  dob: z.string().nullable().optional(),
  organDonor: z.boolean().nullable().optional(),
  bloodGroup: z.string().nullable().optional(),
  comment: z.string().nullable().optional(),
  clientCode: z.string().nullable().optional(),
  pullOutTime: z.string().nullable().optional(),
  pullInTime: z.string().nullable().optional(),
  onBreak: z.boolean().optional(),
  isInactive: z.boolean().optional(),
  lastLocation: z
    .union([
      z.string(),
      z.object({ lat: z.number(), lon: z.number() }),
    ])
    .optional(),
  speed: z.number().nonnegative().nullable().optional(),
  lastEvent: z.string().nullable().optional(),
  nextEvent: z.string().nullable().optional(),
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
  const driverId = Number(id)
  if (!driverId) return apiError("Invalid driver id.", 400, "invalid_request")
  if (!isStaff(ctx) && !(ctx.userType === "driver" && ctx.driverId === driverId)) {
    return apiError("Forbidden: staff access required.", 403, "forbidden")
  }
  const { data: driver, error } = await ctx.supabase
    .from("drivers")
    .select("*")
    .eq("id", driverId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (error) return apiError(error.message, 500)
  if (!driver) return apiError("Driver not found.", 404, "not_found")

  const [{ data: user }, { data: vehicles }] = await Promise.all([
    driver.uuid
      ? ctx.supabase
          .from("users")
          .select("id, uuid, name, email, mobile")
          .eq("uuid", driver.uuid)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    ctx.supabase
      .from("vehicles")
      .select(
        "id, name, make, model, color, year, vin, license_plate, expiration, capacity_type, vehicle_group, mas_vehicle_type, in_active"
      )
      .eq("driver_id", driverId)
      .eq("org_id", ctx.orgId),
  ])

  return apiOk({
    ...driver,
    user: user ?? null,
    vehicle: vehicles?.[0] ?? null,
    vehicles: vehicles ?? [],
  })
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const driverId = Number(id)
  if (!driverId) return apiError("Invalid driver id.", 400, "invalid_request")

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId === driverId
  if (!ctx.canManageDrivers && !isDriverSelf) {
    return apiError(
      "Forbidden: driver management permission required.",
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

  const parsed = patchDriverSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  if (isDriverSelf && !ctx.canManageDrivers) {
    if (
      v.licenseNo !== undefined ||
      v.licenseClass !== undefined ||
      v.licenseIssueDate !== undefined ||
      v.licenseExpiryDate !== undefined ||
      v.emergencyContactName !== undefined ||
      v.emergencyContactNumber !== undefined ||
      v.dob !== undefined ||
      v.organDonor !== undefined ||
      v.bloodGroup !== undefined ||
      v.comment !== undefined ||
      v.clientCode !== undefined ||
      v.isInactive !== undefined
    ) {
      return apiError(
        "Forbidden: drivers may only update telemetry, events, pull times, and break status.",
        403,
        "forbidden"
      )
    }
  }

  const patch: Record<string, unknown> = {}
  if (v.licenseNo !== undefined) patch.license_no = v.licenseNo
  if (v.licenseClass !== undefined) patch.license_class = v.licenseClass
  if (v.licenseIssueDate !== undefined) patch.license_issue_date = v.licenseIssueDate
  if (v.licenseExpiryDate !== undefined) patch.license_expiry_date = v.licenseExpiryDate
  if (v.emergencyContactName !== undefined) {
    patch.emergency_contact_name = v.emergencyContactName
  }
  if (v.emergencyContactNumber !== undefined) {
    patch.emergency_contact_number = v.emergencyContactNumber
  }
  if (v.dob !== undefined) patch.dob = v.dob
  if (v.organDonor !== undefined) patch.organ_donor = v.organDonor
  if (v.bloodGroup !== undefined) patch.blood_group = v.bloodGroup
  if (v.comment !== undefined) patch.comment = v.comment
  if (v.clientCode !== undefined) patch.client_code = v.clientCode
  if (v.pullOutTime !== undefined) patch.pull_out_time = v.pullOutTime
  if (v.pullInTime !== undefined) patch.pull_in_time = v.pullInTime
  if (v.onBreak !== undefined) patch.on_break = v.onBreak
  if (v.isInactive !== undefined) patch.is_inactive = v.isInactive
  if (v.speed !== undefined) patch.speed = v.speed
  if (v.lastEvent !== undefined) patch.last_event = v.lastEvent
  if (v.nextEvent !== undefined) patch.next_event = v.nextEvent
  if (v.lastLocation !== undefined) {
    patch.last_location =
      typeof v.lastLocation === "string"
        ? v.lastLocation
        : `${v.lastLocation.lat},${v.lastLocation.lon}`
  }

  if (Object.keys(patch).length === 0) {
    return apiError("No updatable fields provided.", 400, "invalid_request")
  }

  const { data, error } = await ctx.supabase
    .from("drivers")
    .update(patch as never)
    .eq("id", driverId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .maybeSingle()

  if (error) return apiError(error.message, 400)
  if (!data) return apiError("Driver not found.", 404, "not_found")
  return apiOk(data)
}
