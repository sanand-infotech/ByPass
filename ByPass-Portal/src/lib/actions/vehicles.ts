"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDrivers, canControlVehicles } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { recordVehicleAssignment } from "@/lib/vehicles/assignments"
import { vehicleFormSchema, type VehicleFormValues } from "@/lib/validations/vehicle"
import { describeDbError } from "@/lib/api/db-errors"

export type ActionResult = { ok: true } | { ok: false; error: string }

function toRow(values: VehicleFormValues) {
  return {
    name: values.name.trim(),
    make: values.make.trim(),
    model: values.model.trim(),
    color: values.color.trim(),
    year: values.year.trim(),
    smartphone_login: values.smartphoneLogin.trim(),
    vehicle_group: values.vehicleGroup.trim(),
    capacity_type: values.capacityType || null,
    vin: values.vin.trim(),
    others: values.others.trim(),
    license_plate: values.licensePlate.trim(),
    expiration: values.expiration || null,
    mas_vehicle_type: values.masVehicleType || null,
    comment: values.comment.trim(),
    logistic_care: values.logisticCare.trim(),
    driver_id: values.driverId ? Number(values.driverId) : null,
    in_active: values.inActive,
  }
}

export async function createVehicle(values: VehicleFormValues): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlVehicles(user)) {
    return { ok: false, error: "You don't have permission to add vehicles." }
  }
  const parsed = vehicleFormSchema.safeParse(values)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  }

  const supabase = await createClient()
  const row = toRow(parsed.data)
  const { data: created, error } = await supabase
    .from("vehicles")
    .insert({ ...row, org_id: user.orgId as number })
    .select("id")
    .single()

  if (error) return { ok: false, error: describeDbError(error).message }
  if (row.driver_id != null) {
    await recordVehicleAssignment(supabase, {
      orgId: user.orgId as number,
      vehicleId: created.id,
      fromDriverId: null,
      toDriverId: row.driver_id,
      userId: user.id,
      source: "portal",
    })
  }
  revalidatePath("/vehicles")
  return { ok: true }
}

export async function updateVehicle(
  id: number,
  values: VehicleFormValues
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlVehicles(user)) {
    return { ok: false, error: "You don't have permission to edit vehicles." }
  }
  const parsed = vehicleFormSchema.safeParse(values)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  }

  const supabase = await createClient()
  const row = toRow(parsed.data)
  const { data: before } = await supabase
    .from("vehicles")
    .select("driver_id")
    .eq("id", id)
    .eq("org_id", user.orgId as number)
    .maybeSingle()
  const { error } = await supabase
    .from("vehicles")
    .update(row)
    .eq("id", id)
    .eq("org_id", user.orgId as number)

  if (error) return { ok: false, error: describeDbError(error).message }
  if (before) {
    await recordVehicleAssignment(supabase, {
      orgId: user.orgId as number,
      vehicleId: id,
      fromDriverId: before.driver_id,
      toDriverId: row.driver_id,
      userId: user.id,
      source: "portal",
    })
  }
  revalidatePath("/vehicles")
  return { ok: true }
}

/**
 * Puts a vehicle with a driver, or takes it off them (driverId null). Used from
 * both sides: "Assign driver" on a vehicle and "Assign vehicle" on a driver,
 * so either vehicle or driver permission is enough. A driver can have several
 * vehicles; a vehicle has at most one driver, so assigning moves it.
 */
export async function assignVehicleDriver(
  vehicleId: number,
  driverId: number | null
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!user.orgId || !(canControlVehicles(user) || canControlDrivers(user))) {
    return { ok: false, error: "You don't have permission to assign vehicles." }
  }
  if (!Number.isInteger(vehicleId) || vehicleId <= 0) return { ok: false, error: "Choose a vehicle." }
  if (driverId != null && (!Number.isInteger(driverId) || driverId <= 0)) {
    return { ok: false, error: "Choose a driver." }
  }

  const supabase = await createClient()
  const { data: vehicle } = await supabase
    .from("vehicles")
    .select("id, driver_id")
    .eq("id", vehicleId)
    .eq("org_id", user.orgId)
    .maybeSingle()
  if (!vehicle) return { ok: false, error: "That vehicle wasn't found." }

  if (driverId != null) {
    const { data: driver } = await supabase
      .from("drivers")
      .select("id, is_inactive")
      .eq("id", driverId)
      .eq("org_id", user.orgId)
      .maybeSingle()
    if (!driver) return { ok: false, error: "That driver wasn't found." }
    if (driver.is_inactive) return { ok: false, error: "That driver is inactive. Activate them first." }
  }
  if (vehicle.driver_id === driverId) return { ok: true }

  const { error } = await supabase
    .from("vehicles")
    .update({ driver_id: driverId })
    .eq("id", vehicleId)
    .eq("org_id", user.orgId)
  if (error) return { ok: false, error: describeDbError(error).message }
  await recordVehicleAssignment(supabase, {
    orgId: user.orgId,
    vehicleId,
    fromDriverId: vehicle.driver_id,
    toDriverId: driverId,
    userId: user.id,
    source: "portal",
  })

  revalidatePath("/vehicles")
  revalidatePath(`/vehicles/${vehicleId}`)
  revalidatePath("/drivers")
  for (const id of [vehicle.driver_id, driverId]) if (id != null) revalidatePath(`/drivers/${id}`)
  return { ok: true }
}
