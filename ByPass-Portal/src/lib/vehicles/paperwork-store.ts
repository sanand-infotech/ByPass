import type { SupabaseClient } from "@supabase/supabase-js"

import type { Database } from "@/lib/supabase/database.types"
import { missingColumn } from "@/lib/supabase/optional-columns"

import { currentVehicleForDriver } from "./assignments"
import { pickVehiclePaperwork } from "./paperwork"

type Client = SupabaseClient<Database>
type Err = { code?: string; message: string } | null

/**
 * Vehicle paperwork (driver_vehicle_details and the vehicle_registration document) belongs to the vehicle.
 * A driver provides it for the vehicle they are assigned to; the vehicle keeps it when re-assigned.
 * Everything here falls back to the old one-row-per-driver behaviour on databases without the
 * vehicle_id column (migration 20261213000100 not applied yet).
 */

/** The database lacks the vehicle_id column / the widened unique key (migration not applied). */
export function isLegacySchema(error: Err): boolean {
  if (!error) return false
  // 42P10: ON CONFLICT target has no matching unique constraint (old key without vehicle_id).
  return missingColumn(error) === "vehicle_id" || error.code === "42P10"
}

export const VEHICLE_DETAILS_COLUMNS =
  "id, driver_id, vehicle_id, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, review_status, review_note, created_at, updated_at"
const LEGACY_DETAILS_COLUMNS =
  "id, driver_id, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, review_status, review_note, created_at, updated_at"

export type DetailsRow = {
  id: number
  driver_id: number
  vehicle_id?: number | null
  registration_number: string | null
  engine_number: string | null
  model: string | null
  insurance_policy_number: string | null
  insurer: string | null
  insurance_expiry: string | null
  review_status: string
  review_note: string | null
  created_at: string
  updated_at: string
}

export type PaperworkLookup<Row> = {
  /** The row to show the driver: their own for the vehicle, else what is on file for the vehicle. */
  row: Row | null
  /** The driver's own row for their current vehicle (their vehicle-less row if they have no vehicle). It is
   * what a resubmission overwrites and what can lock them; null = they may submit a new row. */
  own: Row | null
  vehicleId: number | null
  legacy: boolean
}

/** Vehicle details a driver sees and edits. */
export async function lookupVehicleDetails(supabase: Client, orgId: number, driverId: number): Promise<PaperworkLookup<DetailsRow> & { error: Err }> {
  const vehicleId = await currentVehicleForDriver(supabase, orgId, driverId)
  const mine = await supabase
    .from("driver_vehicle_details")
    .select(VEHICLE_DETAILS_COLUMNS)
    .eq("org_id", orgId)
    .eq("driver_id", driverId)
    .order("updated_at", { ascending: false })
  if (isLegacySchema(mine.error)) {
    const old = await supabase
      .from("driver_vehicle_details")
      .select(LEGACY_DETAILS_COLUMNS)
      .eq("org_id", orgId)
      .eq("driver_id", driverId)
      .order("created_at", { ascending: false })
      .limit(1)
    const row = (old.data?.[0] as DetailsRow | undefined) ?? null
    return { row, own: row, vehicleId, legacy: true, error: old.error }
  }
  if (mine.error) return { row: null, own: null, vehicleId, legacy: false, error: mine.error }

  const rows = (mine.data ?? []) as DetailsRow[]
  if (vehicleId == null) {
    const own = rows.find((r) => r.vehicle_id == null) ?? null
    return { row: own, own, vehicleId, legacy: false, error: null }
  }
  const own = rows.find((r) => r.vehicle_id === vehicleId) ?? null
  if (own) return { row: own, own, vehicleId, legacy: false, error: null }

  // Nothing of theirs for this vehicle yet: show what the vehicle already has on file.
  const forVehicle = await supabase
    .from("driver_vehicle_details")
    .select(VEHICLE_DETAILS_COLUMNS)
    .eq("org_id", orgId)
    .eq("vehicle_id", vehicleId)
  const onFile = pickVehiclePaperwork((forVehicle.data ?? []) as DetailsRow[])
  // Paperwork they gave before vehicles were tracked still counts for them.
  const legacyOwn = rows.find((r) => r.vehicle_id == null) ?? null
  return { row: onFile ?? legacyOwn, own: null, vehicleId, legacy: false, error: forVehicle.error }
}

const DOC_COLUMNS = "id, driver_id, vehicle_id, kind, storage_path, review_status, reviewed_at, review_note, created_at, updated_at"

export type DocRow = {
  id: number
  driver_id: number
  vehicle_id?: number | null
  kind: string
  storage_path: string
  review_status: string
  reviewed_at: string | null
  review_note: string | null
  created_at: string
  updated_at: string
}

/** The vehicle_registration document a driver sees: theirs for the current vehicle, else the vehicle's. */
export async function lookupVehicleDocument(
  supabase: Client,
  orgId: number,
  driverId: number,
  vehicleId: number | null
): Promise<{ row: DocRow | null; own: DocRow | null }> {
  const mine = await supabase
    .from("driver_documents")
    .select(DOC_COLUMNS)
    .eq("org_id", orgId)
    .eq("driver_id", driverId)
    .eq("kind", "vehicle_registration")
  if (mine.error) return { row: null, own: null } // legacy schema: caller keeps its old result
  const rows = (mine.data ?? []) as DocRow[]
  const own = rows.find((r) => r.vehicle_id === vehicleId) ?? null
  if (own || vehicleId == null) return { row: own, own }
  const forVehicle = await supabase
    .from("driver_documents")
    .select(DOC_COLUMNS)
    .eq("org_id", orgId)
    .eq("vehicle_id", vehicleId)
    .eq("kind", "vehicle_registration")
  const legacyOwn = rows.find((r) => r.vehicle_id == null) ?? null
  return { row: pickVehiclePaperwork((forVehicle.data ?? []) as DocRow[]) ?? legacyOwn, own: null }
}
