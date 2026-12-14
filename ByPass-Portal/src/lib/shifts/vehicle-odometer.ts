import type { SupabaseClient } from "@supabase/supabase-js"

import type { Database } from "@/lib/supabase/database.types"

import { parseOdometer, type OdometerPoint } from "./odometer"

type Client = SupabaseClient<Database>

type Row = {
  odometer_reading: string | null
  time: string | null
}

function toPoint(row: Row | null | undefined): OdometerPoint | null {
  if (!row?.time) return null
  const reading = parseOdometer(row.odometer_reading)
  return reading == null ? null : { reading, time: row.time }
}

/**
 * Neighbouring readings for one vehicle around `time`: its latest reading at
 * or before it, and its earliest after it (back-dated entries only). Goes through
 * a database function because row-level security hides other drivers' rows, while
 * a vehicle's odometer history spans every driver that used it.
 */
export async function getOdometerNeighbours(
  supabase: Client,
  _orgId: number,
  vehicleId: number,
  time: string
): Promise<{ previous: OdometerPoint | null; next: OdometerPoint | null; error?: string }> {
  const { data, error } = await supabase.rpc("vehicle_odometer_neighbours" as never, {
    p_vehicle_id: vehicleId,
    p_time: time,
  } as never)
  if (error) return { previous: null, next: null, error: `${error.code ?? ""} ${error.message}`.trim() }

  const rows = (data ?? []) as unknown as (Row & { which: "prev" | "next" })[]
  const pick = (which: "prev" | "next") => toPoint(rows.find((r) => r.which === which))
  return { previous: pick("prev"), next: pick("next") }
}

export type VehicleOdometerRow = {
  id: number
  driver_id: number | null
  pull_type: string | null
  odometer_reading: string | null
  time: string | null
  address: string | null
}

export async function getVehicleOdometerHistory(
  supabase: Client,
  vehicleId: number,
  limit: number
): Promise<{ items: VehicleOdometerRow[]; error?: { code?: string; message: string } }> {
  const { data, error } = await supabase.rpc("vehicle_odometer_history" as never, {
    p_vehicle_id: vehicleId,
    p_limit: limit,
  } as never)
  if (error) return { items: [], error }
  return { items: (data ?? []) as unknown as VehicleOdometerRow[] }
}
