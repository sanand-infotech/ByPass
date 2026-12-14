import "server-only"

import { isMissingTableError } from "@/lib/api/db-errors"
import type { ShiftDay } from "@/lib/drivers/shift-templates"
import { createClient } from "@/lib/supabase/server"

export type ShiftPattern = { days: ShiftDay[]; enabled: boolean; error?: string }

/** A driver's weekly shift pattern; empty (and not enabled) before the migration. */
export async function getShiftPattern(orgId: number, driverId: number): Promise<ShiftPattern> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("driver_shift_templates")
    .select("weekday, start_time, end_time, vehicle_id")
    .eq("org_id", orgId)
    .eq("driver_id", driverId)
    .order("weekday")
  if (error) {
    if (isMissingTableError(error)) return { days: [], enabled: false }
    return { days: [], enabled: true, error: error.message }
  }
  return {
    enabled: true,
    days: (data ?? []).map((r) => ({
      weekday: r.weekday,
      start: r.start_time.slice(0, 5),
      end: r.end_time.slice(0, 5),
      vehicleId: r.vehicle_id,
    })),
  }
}
