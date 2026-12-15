"use server"

import { revalidatePath } from "next/cache"

import { describeDbError, isMissingTableError } from "@/lib/api/db-errors"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDrivers } from "@/lib/auth/permissions"
import { validateShiftDays, type ShiftDay } from "@/lib/drivers/shift-templates"
import { createClient } from "@/lib/supabase/server"

export type ActionResult = { ok: true } | { ok: false; error: string }

const NOT_ENABLED = "Weekly shift patterns aren't enabled in this database yet (migration not applied)."

/** Replace a driver's weekly shift pattern with `days` (one entry per working weekday). */
export async function saveShiftPatternAction(driverId: number, days: ShiftDay[]): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDrivers(user)) return { ok: false, error: "You don't have permission to edit drivers." }
  if (!Number.isInteger(driverId) || driverId <= 0) return { ok: false, error: "Driver not found." }
  if (!Array.isArray(days)) return { ok: false, error: "Invalid shift pattern." }
  const clean = days.map((d) => ({
    weekday: Number(d.weekday),
    start: String(d.start ?? ""),
    end: String(d.end ?? ""),
    vehicleId: d.vehicleId == null ? null : Number(d.vehicleId),
  }))
  const problem = validateShiftDays(clean)
  if (problem) return { ok: false, error: problem }

  const supabase = await createClient()
  const vehicleIds = [...new Set(clean.map((d) => d.vehicleId).filter((v): v is number => v != null))]
  const [{ data: driver }, { data: vehicles }] = await Promise.all([
    supabase.from("drivers").select("id").eq("org_id", user.orgId).eq("id", driverId).maybeSingle(),
    vehicleIds.length
      ? supabase.from("vehicles").select("id").eq("org_id", user.orgId).in("id", vehicleIds)
      : Promise.resolve({ data: [] as { id: number }[] }),
  ])
  if (!driver) return { ok: false, error: "Driver not found in your organization." }
  if ((vehicles ?? []).length !== vehicleIds.length) return { ok: false, error: "Vehicle not found in your organization." }

  const keep = clean.map((d) => d.weekday)
  let remove = supabase.from("driver_shift_templates").delete().eq("org_id", user.orgId).eq("driver_id", driverId)
  if (keep.length) remove = remove.not("weekday", "in", `(${keep.join(",")})`)
  const { error: delError } = await remove
  if (delError) return { ok: false, error: isMissingTableError(delError) ? NOT_ENABLED : describeDbError(delError).message }

  if (clean.length) {
    const now = new Date().toISOString()
    const { error } = await supabase.from("driver_shift_templates").upsert(
      clean.map((d) => ({
        org_id: user.orgId!,
        driver_id: driverId,
        weekday: d.weekday,
        start_time: d.start,
        end_time: d.end,
        vehicle_id: d.vehicleId,
        updated_at: now,
      })),
      { onConflict: "driver_id,weekday" }
    )
    if (error) return { ok: false, error: isMissingTableError(error) ? NOT_ENABLED : describeDbError(error).message }
  }

  revalidatePath(`/drivers/${driverId}`)
  return { ok: true }
}
