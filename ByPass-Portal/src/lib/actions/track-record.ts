"use server"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { getDriverDay, type DriverDayTrack } from "@/lib/data/track-record"
import { createClient } from "@/lib/supabase/server"

export type DriverDayResult = { ok: true; day: DriverDayTrack } | { ok: false; error: string }

/**
 * Not a mutation: the Track Record day view loads through here from the
 * browser so the day can follow the viewer's own time zone (the server only
 * knows UTC) and refresh while the driver is still online.
 */
export async function getDriverDayAction(
  driverId: number,
  date: string,
  utcOffsetMinutes: number
): Promise<DriverDayResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!Number.isInteger(driverId) || driverId <= 0) return { ok: false, error: "Choose a driver." }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Choose a date." }
  // Real offsets run from UTC−12 to UTC+14.
  const offset = Number.isFinite(utcOffsetMinutes) ? Math.max(-720, Math.min(840, Math.round(utcOffsetMinutes))) : 0

  const supabase = await createClient()
  const { data: driver } = await supabase
    .from("drivers")
    .select("id")
    .eq("id", driverId)
    .eq("org_id", user.orgId)
    .maybeSingle()
  if (!driver) return { ok: false, error: "That driver wasn't found." }

  return { ok: true, day: await getDriverDay(user.orgId, driverId, date, offset) }
}
