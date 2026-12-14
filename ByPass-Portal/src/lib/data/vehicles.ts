import "server-only"

import { createClient } from "@/lib/supabase/server"

// Unlike Trips (scoped to one day, potentially hundreds of rows), a fleet's
// vehicle list is small — the Flutter original has no pagination here
// either (loads every vehicle for the org in one query). So this fetches
// every field up front, including the ones only shown in Details, rather
// than a separate on-demand detail fetch per row.
export type VehicleItem = {
  id: number
  name: string | null
  make: string | null
  model: string | null
  color: string | null
  year: string | null
  smartphoneLogin: string | null
  comment: string | null
  vin: string | null
  others: string | null
  licensePlate: string | null
  expiration: string | null
  inActive: boolean
  vehicleGroup: string | null
  capacityType: string | null
  masVehicleType: string | null
  logisticCare: string | null
  driverId: number | null
  driverName: string | null
}

export async function getVehicles(orgId: number): Promise<VehicleItem[]> {
  const supabase = await createClient()

  // No ordering in the Flutter original either — matching that (there's no
  // natural sort key like a date here, unlike Trips).
  const { data: rows } = await supabase
    .from("vehicles")
    .select(
      "id, name, make, model, color, year, smartphone_login, comment, vin, others, license_plate, expiration, in_active, vehicle_group, capacity_type, mas_vehicle_type, logistic_care, driver_id"
    )
    .eq("org_id", orgId)

  if (!rows || rows.length === 0) return []

  const driverIds = [...new Set(rows.map((r) => r.driver_id).filter((v): v is number => v != null))]
  const { data: drivers } = driverIds.length
    ? await supabase.from("drivers").select("id, uuid").in("id", driverIds)
    : { data: [] }
  const uuids = [...new Set((drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }
  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const driverUuidById = new Map((drivers ?? []).map((d) => [d.id, d.uuid]))

  return rows.map((r) => {
    const uuid = r.driver_id ? driverUuidById.get(r.driver_id) : null
    return {
      id: r.id,
      name: r.name,
      make: r.make,
      model: r.model,
      color: r.color,
      year: r.year,
      smartphoneLogin: r.smartphone_login,
      comment: r.comment,
      vin: r.vin,
      others: r.others,
      licensePlate: r.license_plate,
      expiration: r.expiration,
      inActive: !!r.in_active,
      vehicleGroup: r.vehicle_group,
      capacityType: r.capacity_type,
      masVehicleType: r.mas_vehicle_type,
      logisticCare: r.logistic_care,
      driverId: r.driver_id,
      driverName: (uuid && nameByUuid.get(uuid)) || null,
    }
  })
}
