import type { SupabaseClient } from "@supabase/supabase-js"

import { isMissingTableError } from "@/lib/api/db-errors"
import type { Database } from "@/lib/supabase/database.types"

import { pickCurrentVehicle } from "./paperwork"

type Client = SupabaseClient<Database>

/**
 * Records a change of a vehicle's driver in vehicle_driver_assignments: closes the open period and, when
 * the vehicle gets a driver, opens a new one. Call it AFTER vehicles.driver_id was saved. Best-effort:
 * the assignment itself already succeeded, so a failure here is returned, not thrown, and a database
 * without the history table (migration not applied yet) is silently skipped.
 */
export async function recordVehicleAssignment(
  supabase: Client,
  args: {
    orgId: number
    vehicleId: number
    fromDriverId: number | null
    toDriverId: number | null
    userId: number | null
    source: "portal" | "api"
  }
): Promise<{ error?: string }> {
  const { orgId, vehicleId, fromDriverId, toDriverId, userId, source } = args
  if (fromDriverId === toDriverId) return {}
  const now = new Date().toISOString()

  const closed = await supabase
    .from("vehicle_driver_assignments")
    .update({ unassigned_at: now, unassigned_by: userId })
    .eq("org_id", orgId)
    .eq("vehicle_id", vehicleId)
    .is("unassigned_at", null)
  if (closed.error) return isMissingTableError(closed.error) ? {} : { error: closed.error.message }

  if (toDriverId != null) {
    const opened = await supabase.from("vehicle_driver_assignments").insert({
      org_id: orgId,
      vehicle_id: vehicleId,
      driver_id: toDriverId,
      assigned_at: now,
      assigned_by: userId,
      source,
    })
    if (opened.error) return { error: opened.error.message }
  }
  return {}
}

/** The vehicle a driver works with now (see pickCurrentVehicle), or null if they have none. */
export async function currentVehicleForDriver(supabase: Client, orgId: number, driverId: number): Promise<number | null> {
  const { data: vehicles } = await supabase
    .from("vehicles")
    .select("id")
    .eq("org_id", orgId)
    .eq("driver_id", driverId)
    .not("in_active", "is", true)
  const ids = (vehicles ?? []).map((v) => v.id)
  if (ids.length <= 1) return ids[0] ?? null
  const { data: open } = await supabase
    .from("vehicle_driver_assignments")
    .select("vehicle_id, assigned_at")
    .eq("org_id", orgId)
    .eq("driver_id", driverId)
    .is("unassigned_at", null)
  return pickCurrentVehicle(ids, open ?? [])
}
