/**
 * Vehicle history derived from its pull-out / pull-in records. The database has
 * no vehicle-assignment history table, so "who drove it" and "which days it was
 * out" come from the readings drivers recorded against the vehicle.
 */

export type PullEvent = {
  driver_id: number | null
  pull_type: string | null
  time: string | null
  odometer_reading: string | null
}

export type DriverUsage = {
  driverId: number
  firstUsed: string
  lastUsed: string
  readings: number
  /** Highest minus lowest odometer this driver recorded in the vehicle (null with < 2 readings). */
  kmDriven: number | null
  /** The vehicle's latest recorded event was by this driver. */
  isLatest: boolean
}

function reading(raw: string | null): number | null {
  if (raw == null) return null
  const n = Number(raw.trim().replace(/,/g, ""))
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Drivers who used the vehicle, most recent first. */
export function summarizeDrivers(events: PullEvent[]): DriverUsage[] {
  const timed = events.filter((e) => e.driver_id != null && e.time)
  const byDriver = new Map<number, PullEvent[]>()
  for (const e of timed) {
    const list = byDriver.get(e.driver_id as number) ?? []
    list.push(e)
    byDriver.set(e.driver_id as number, list)
  }
  const latest = timed.reduce<PullEvent | null>((a, e) => (!a || (e.time as string) > (a.time as string) ? e : a), null)

  return [...byDriver.entries()]
    .map(([driverId, list]) => {
      const times = list.map((e) => e.time as string).sort()
      const odos = list.map((e) => reading(e.odometer_reading)).filter((n): n is number => n != null)
      return {
        driverId,
        firstUsed: times[0],
        lastUsed: times[times.length - 1],
        readings: list.length,
        kmDriven: odos.length >= 2 ? Math.round((Math.max(...odos) - Math.min(...odos)) * 10) / 10 : null,
        isLatest: latest?.driver_id === driverId,
      }
    })
    .sort((a, b) => b.lastUsed.localeCompare(a.lastUsed))
}

export type Shift = { driverId: number; start: string; end: string | null }

/** Pairs each pull-out with that driver's next pull-in. An unmatched pull-out is an open shift. */
export function buildShifts(events: Pick<PullEvent, "driver_id" | "pull_type" | "time">[]): Shift[] {
  const sorted = events
    .filter((e) => e.driver_id != null && e.time && (e.pull_type === "pullOut" || e.pull_type === "pullIn"))
    .sort((a, b) => (a.time as string).localeCompare(b.time as string))
  const open = new Map<number, Shift>()
  const shifts: Shift[] = []
  for (const e of sorted) {
    const id = e.driver_id as number
    if (e.pull_type === "pullOut") {
      const prior = open.get(id)
      if (prior) shifts.push(prior) // a second pull-out without a pull-in: keep the earlier one open-ended
      open.set(id, { driverId: id, start: e.time as string, end: null })
    } else {
      const cur = open.get(id)
      if (cur) {
        shifts.push({ ...cur, end: e.time as string })
        open.delete(id)
      }
    }
  }
  return [...shifts, ...open.values()].sort((a, b) => b.start.localeCompare(a.start))
}

/** UTC calendar days (yyyy-mm-dd) each driver had the vehicle out; an open shift counts through `now`. */
export function shiftDays(shifts: Shift[], now: Date = new Date()): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>()
  for (const s of shifts) {
    const days = out.get(s.driverId) ?? new Set<string>()
    const start = new Date(s.start)
    const end = s.end ? new Date(s.end) : now
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()))
    const last = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())
    for (let guard = 0; d.getTime() <= last && guard < 400; guard++) {
      days.add(d.toISOString().slice(0, 10))
      d.setUTCDate(d.getUTCDate() + 1)
    }
    out.set(s.driverId, days)
  }
  return out
}

export type ExpiryState = { state: "expired" | "expiring" | "ok"; days: number }

/** Registration / insurance date check; "expiring" means within 30 days. */
export function expiryState(date: string | null | undefined, now: Date = new Date()): ExpiryState | null {
  if (!date) return null
  const t = Date.parse(date.length <= 10 ? `${date}T00:00:00Z` : date)
  if (Number.isNaN(t)) return null
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const days = Math.round((t - today) / 86_400_000)
  return { state: days < 0 ? "expired" : days <= 30 ? "expiring" : "ok", days }
}
