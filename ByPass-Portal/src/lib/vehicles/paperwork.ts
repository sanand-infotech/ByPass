// Vehicle paperwork belongs to the vehicle; drivers only provide it. Pure helpers (no imports) so the
// unit tests can load them directly.

type ReviewRow = { id: number; review_status: string; updated_at: string | null; created_at?: string | null }

const at = (r: ReviewRow) => r.updated_at ?? r.created_at ?? ""

/**
 * The paperwork row a vehicle shows when several drivers have provided some: the newest VERIFIED row,
 * else the newest row of any status. Returns null for an empty list.
 */
export function pickVehiclePaperwork<T extends ReviewRow>(rows: T[]): T | null {
  if (rows.length === 0) return null
  const newestFirst = [...rows].sort((a, b) => at(b).localeCompare(at(a)) || b.id - a.id)
  return newestFirst.find((r) => r.review_status === "verified") ?? newestFirst[0]
}

/**
 * The vehicle a driver is working with now, used to attach paperwork they submit from the app.
 * One vehicle: that one. Several: the one assigned to them most recently (open assignment periods),
 * else the lowest id. None: null (paperwork is then kept on the driver, as before).
 */
export function pickCurrentVehicle(
  vehicleIds: number[],
  openAssignments: { vehicle_id: number; assigned_at: string }[]
): number | null {
  if (vehicleIds.length === 0) return null
  if (vehicleIds.length === 1) return vehicleIds[0]
  const latest = openAssignments
    .filter((a) => vehicleIds.includes(a.vehicle_id))
    .sort((a, b) => b.assigned_at.localeCompare(a.assigned_at))[0]
  return latest?.vehicle_id ?? Math.min(...vehicleIds)
}

export type AssignmentPeriod = {
  driverId: number
  assignedAt: string
  unassignedAt: string | null
  source: string
}

/** Length of an assignment period in whole days (open periods run to `now`). */
export function periodDays(p: { assignedAt: string; unassignedAt: string | null }, now: Date): number {
  const end = p.unassignedAt ? Date.parse(p.unassignedAt) : now.getTime()
  return Math.max(0, Math.floor((end - Date.parse(p.assignedAt)) / 86_400_000))
}
