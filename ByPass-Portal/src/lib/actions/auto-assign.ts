"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { getDispatchRules } from "@/lib/data/dispatch-settings"
import { loadDispatchDay, toPlanTrip } from "@/lib/data/dispatch-day"
import { readOrgMetrics } from "@/lib/data/org-metrics"
import { planAutoAssign, AUTO_ASSIGN_DEFAULTS, type ProposedAssignment } from "@/lib/dispatch/auto-assign"
import type { DistanceUnit } from "@/lib/metrics/units"
import { createClient } from "@/lib/supabase/server"
import { assignTripToDriver } from "@/lib/trips/assign"

// "Auto-assign" on the Schedule: proposes a driver for each unassigned trip
// of a day (previewAutoAssign, read-only), then assigns the rows the
// dispatcher kept (applyAutoAssign) through the same path as assigning by
// hand. The plan itself is lib/dispatch/auto-assign.ts.

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_APPLY = 500

export type AutoAssignTripInfo = {
  id: number
  tripNumber: string
  /** "HH:MM:SS" or null (will call). */
  pickupTime: string | null
  returnPickupTime: string | null
  tripType: string | null
  spaceType: string | null
}

export type AutoAssignPreview =
  | {
      ok: true
      date: string
      assignments: ProposedAssignment[]
      unassignable: { tripId: number; reason: string }[]
      trips: AutoAssignTripInfo[]
      settings: { speedMph: number; bufferMinutes: number; distanceUnit: DistanceUnit }
      /** How many drivers were considered (active in the org). */
      driverCount: number
      /** The active drivers, for picking one by hand for a trip the plan left over. */
      drivers: { id: number; name: string }[]
    }
  | { ok: false; error: string }

export type AutoAssignApplyResult =
  | { ok: true; results: { tripId: number; ok: boolean; error?: string; notified?: boolean }[] }
  | { ok: false; error: string }

/** The proposed driver for each of the day's unassigned trips. Reads only. */
export async function previewAutoAssign(date: string): Promise<AutoAssignPreview> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to assign drivers." }
  if (typeof date !== "string" || !DATE.test(date)) return { ok: false, error: "Pick a single day first." }
  const orgId = user.orgId
  const supabase = await createClient()

  const rules = await getDispatchRules(supabase, orgId)
  const day = await loadDispatchDay(supabase, orgId, date, rules)
  if (!day.ok) return day
  const { unassigned, drivers } = day

  const { distanceUnit } = await readOrgMetrics(supabase, orgId)
  const settings = {
    speedMph: rules.averageSpeedMph || AUTO_ASSIGN_DEFAULTS.speedMph,
    bufferMinutes: AUTO_ASSIGN_DEFAULTS.bufferMinutes,
    distanceUnit,
  }
  const plan = planAutoAssign(
    unassigned.map((r) => toPlanTrip(r, date)),
    drivers,
    // Pickup times from the closest driver: the fewest empty miles decide, with no allowance for spreading trips.
    { ...settings, serviceLevels: rules.serviceLevels, ...(rules.pickupCalc === "driver" ? { tieMiles: 0 } : {}) }
  )

  return {
    ok: true,
    date,
    ...plan,
    trips: unassigned.map((r) => ({
      id: r.id,
      tripNumber: r.trip_number ?? `#${r.id}`,
      pickupTime: r.trip_time_only,
      returnPickupTime: r.return_trip_time_only,
      tripType: r.trip_type,
      spaceType: r.space_type,
    })),
    settings,
    driverCount: drivers.length,
    drivers: drivers.map((d) => ({ id: d.id, name: d.name })).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

/**
 * Assigns the rows the dispatcher kept, one by one through the same path as a
 * manual assignment (pickup codes, history line, driver notification). Each
 * trip is re-checked: one that got a driver, left pending or moved to another
 * day since the preview is skipped and reported.
 */
export async function applyAutoAssign(
  date: string,
  assignments: { tripId: number; driverId: number }[]
): Promise<AutoAssignApplyResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to assign drivers." }
  if (typeof date !== "string" || !DATE.test(date)) return { ok: false, error: "Pick a single day first." }
  if (!Array.isArray(assignments) || assignments.length === 0) return { ok: false, error: "Nothing to assign." }
  if (assignments.length > MAX_APPLY) return { ok: false, error: `Assign at most ${MAX_APPLY} trips at a time.` }
  const valid = (n: unknown) => Number.isInteger(n) && (n as number) > 0
  if (!assignments.every((a) => a && valid(a.tripId) && valid(a.driverId))) return { ok: false, error: "Invalid assignment." }
  if (new Set(assignments.map((a) => a.tripId)).size !== assignments.length) return { ok: false, error: "A trip appears twice." }

  const supabase = await createClient()
  const actor = { orgId: user.orgId, userId: user.id, actorName: user.name }
  const results: { tripId: number; ok: boolean; error?: string; notified?: boolean }[] = []
  for (const a of assignments) {
    try {
      const r = await assignTripToDriver(supabase, actor, a.tripId, a.driverId, { onlyIfUnassigned: true, date })
      results.push(r.ok ? { tripId: a.tripId, ok: true, notified: r.notified } : { tripId: a.tripId, ok: false, error: r.error })
    } catch (err) {
      console.error("[auto-assign] assign failed", a.tripId, err)
      results.push({ tripId: a.tripId, ok: false, error: "Couldn't assign this trip." })
    }
  }

  if (results.some((r) => r.ok)) {
    revalidatePath("/trips")
    revalidatePath("/schedule")
    revalidatePath("/home")
  }
  return { ok: true, results }
}
