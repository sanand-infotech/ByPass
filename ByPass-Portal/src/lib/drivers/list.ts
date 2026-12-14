import { buildShifts, expiryState, type ExpiryState } from "../vehicles/history.ts"

export type DriverStatus = "on_shift" | "available" | "on_break" | "inactive"

export const DRIVER_STATUS_LABEL: Record<DriverStatus, string> = {
  on_shift: "On shift",
  available: "Available",
  on_break: "On break",
  inactive: "Inactive",
}

export type DriverStatusFilter = DriverStatus | "all" | "attention"

export function parseDriverStatusFilter(value: string | string[] | undefined): DriverStatusFilter {
  const v = Array.isArray(value) ? value[0] : value
  return v === "on_shift" || v === "available" || v === "on_break" || v === "inactive" || v === "attention"
    ? v
    : "all"
}

/** Inactive wins over everything; then a live shift; then the break flag. */
export function driverStatus(d: { isInactive: boolean; onBreak: boolean; onShift: boolean }): DriverStatus {
  if (d.isInactive) return "inactive"
  if (d.onShift) return "on_shift"
  if (d.onBreak) return "on_break"
  return "available"
}

type PullEvent = { driver_id: number | null; pull_type: string | null; time: string | null }

/**
 * Drivers with a pull-out and no pull-in yet. A pull-out older than a day
 * with no pull-in is a forgotten pull-in, not a live shift (same rule as the
 * Home dashboard).
 */
export function driversOnShiftNow(events: PullEvent[], now: Date = new Date()): Set<number> {
  const live = new Set<number>()
  for (const s of buildShifts(events)) {
    if (s.end == null && now.getTime() - new Date(s.start).getTime() < 24 * 3_600_000) live.add(s.driverId)
  }
  return live
}

export type DriverRowLike = {
  name: string | null
  email: string | null
  mobile: string | null
  status: DriverStatus
  licence: ExpiryState | null
  docsPending: number
  vehicles: string[]
}

/** A driver needs attention when paperwork is waiting or their licence is expiring/expired. */
export function needsAttention(d: Pick<DriverRowLike, "status" | "licence" | "docsPending">): boolean {
  if (d.status === "inactive") return false
  return d.docsPending > 0 || d.licence?.state === "expired" || d.licence?.state === "expiring"
}

export function filterDrivers<T extends DriverRowLike>(rows: T[], q: string, status: DriverStatusFilter): T[] {
  const needle = q.trim().toLowerCase()
  return rows.filter((d) => {
    if (status === "attention" ? !needsAttention(d) : status !== "all" && d.status !== status) return false
    if (!needle) return true
    return [d.name, d.email, d.mobile, ...d.vehicles].some((v) => v?.toLowerCase().includes(needle))
  })
}

export function countDrivers(rows: DriverRowLike[]): Record<DriverStatusFilter, number> {
  const out: Record<DriverStatusFilter, number> = {
    all: rows.length,
    on_shift: 0,
    available: 0,
    on_break: 0,
    inactive: 0,
    attention: 0,
  }
  for (const d of rows) {
    out[d.status]++
    if (needsAttention(d)) out.attention++
  }
  return out
}

export { expiryState }
