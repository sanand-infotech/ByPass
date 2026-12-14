/**
 * Pull-in / pull-out odometer rules. Odometer readings belong to a vehicle:
 * each vehicle has its own chronological history, independent of which driver
 * took the reading. Pure functions, no I/O, so they can be unit tested.
 */

export const MAX_ODOMETER = 9_999_999

export type OdometerPoint = { reading: number; time: string }

export type OdometerCheck =
  | { ok: true }
  | {
      ok: false
      code: "odometer_decreased" | "odometer_exceeds_later"
      message: string
      /** The reading the new one conflicts with. */
      conflictReading: number
      conflictTime: string
    }

/** "48,210.5 km" -> 48210.5. Returns null for anything that is not a sane odometer value. */
export function parseOdometer(raw: unknown): number | null {
  if (typeof raw === "number") return validReading(raw)
  if (typeof raw !== "string") return null
  const cleaned = raw.trim().replace(/,/g, "").replace(/\s*(km|kms|mi|miles)$/i, "")
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null
  return validReading(Number(cleaned))
}

function validReading(n: number): number | null {
  return Number.isFinite(n) && n >= 0 && n <= MAX_ODOMETER ? n : null
}

/** Stored as text in pull_in_out_history.odometer_reading; keep the canonical form. */
export function formatOdometer(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1)))
}

/**
 * A vehicle's odometer never goes backwards. `previous` is the vehicle's latest
 * reading at or before `time`; `next` its earliest reading after `time`
 * (only exists for back-dated entries).
 */
export function checkOdometerSequence(input: {
  reading: number
  previous: OdometerPoint | null
  next: OdometerPoint | null
}): OdometerCheck {
  const { reading, previous, next } = input
  if (previous && reading < previous.reading) {
    return {
      ok: false,
      code: "odometer_decreased",
      message: `Odometer ${formatOdometer(reading)} is lower than this vehicle's previous reading of ${formatOdometer(previous.reading)}.`,
      conflictReading: previous.reading,
      conflictTime: previous.time,
    }
  }
  if (next && reading > next.reading) {
    return {
      ok: false,
      code: "odometer_exceeds_later",
      message: `Odometer ${formatOdometer(reading)} is higher than this vehicle's later reading of ${formatOdometer(next.reading)}.`,
      conflictReading: next.reading,
      conflictTime: next.time,
    }
  }
  return { ok: true }
}

/**
 * Same key the mobile apps write: `<driver>_<y>_<m>_<d>_<out|in>` (UTC day).
 * When that key is already used by a different record, a time suffix keeps
 * both instead of overwriting the earlier one.
 */
export function buildPullIdentifier(
  driverId: number,
  pullType: "pullIn" | "pullOut",
  time: string,
  suffixWithTime = false
): string {
  const d = new Date(time)
  const key = pullType === "pullOut" ? "out" : "in"
  const base = `${driverId}_${d.getUTCFullYear()}_${d.getUTCMonth() + 1}_${d.getUTCDate()}_${key}`
  return suffixWithTime ? `${base}_${d.getTime()}` : base
}
