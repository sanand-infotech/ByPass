// Column definitions and row checks for the editable CSV import preview.
// No imports, so the unit tests can load it directly.

export type ImportColumn<K extends string> = {
  key: K
  label: string
  /** Tailwind width class for the input. */
  width: string
  placeholder?: string
  required?: boolean
  kind?: "date" | "time" | "phone" | "email" | "text" | "number"
}

export type TripRowKey =
  | "tripNumber"
  | "tripDate"
  | "name"
  | "memberPhone"
  | "street"
  | "city"
  | "state"
  | "zipcode"
  | "dropStreet"
  | "dropCity"
  | "dropState"
  | "dropZipcode"
  | "pickupTime"
  | "appointmentTime"
  | "destinationName"
  | "destinationPhone"
  | "tripCost"
  | "tripMiles"

export type PassengerRowKey = "name" | "phone" | "street" | "city" | "state" | "zipcode" | "email" | "dob"

export const TRIP_COLUMNS: ImportColumn<TripRowKey>[] = [
  { key: "tripNumber", label: "Trip #", width: "w-28", placeholder: "10042A", required: true },
  { key: "tripDate", label: "Date", width: "w-36", placeholder: "2026-12-08", required: true, kind: "date" },
  { key: "name", label: "Passenger", width: "w-40", placeholder: "Jane Doe", required: true },
  { key: "memberPhone", label: "Phone", width: "w-36", placeholder: "+15551234567", required: true, kind: "phone" },
  { key: "street", label: "Pickup street", width: "w-44", required: true },
  { key: "city", label: "Pickup city", width: "w-32", required: true },
  { key: "state", label: "State", width: "w-16" },
  { key: "zipcode", label: "Zip", width: "w-20" },
  { key: "dropStreet", label: "Drop-off street", width: "w-44", required: true },
  { key: "dropCity", label: "Drop-off city", width: "w-32", required: true },
  { key: "dropState", label: "State", width: "w-16" },
  { key: "dropZipcode", label: "Zip", width: "w-20" },
  { key: "pickupTime", label: "Pickup time", width: "w-24", placeholder: "08:30", kind: "time" },
  { key: "appointmentTime", label: "Appt time", width: "w-24", placeholder: "09:00", kind: "time" },
  { key: "destinationName", label: "Destination", width: "w-36" },
  { key: "destinationPhone", label: "Destination phone", width: "w-36", kind: "phone" },
]

/**
 * What the broker pays for each leg and the leg's miles. Office-only: shown and imported for people who can
 * change billing (see TRIP_REVENUE_KEYS), summed per trip on import.
 */
export const TRIP_REVENUE_COLUMNS: ImportColumn<TripRowKey>[] = [
  { key: "tripCost", label: "Trip cost ($)", width: "w-24", placeholder: "113.14", kind: "number" },
  { key: "tripMiles", label: "Miles", width: "w-20", placeholder: "50.08", kind: "number" },
]

export const TRIP_REVENUE_KEYS: TripRowKey[] = TRIP_REVENUE_COLUMNS.map((c) => c.key)

/** The preview's columns: the trip columns, plus cost and miles for people who may see revenue. */
export function tripColumnsFor(canSeeRevenue: boolean): ImportColumn<TripRowKey>[] {
  return canSeeRevenue ? [...TRIP_COLUMNS, ...TRIP_REVENUE_COLUMNS] : TRIP_COLUMNS
}

export const PASSENGER_COLUMNS: ImportColumn<PassengerRowKey>[] = [
  { key: "name", label: "Name", width: "w-40", placeholder: "Jane Doe", required: true },
  { key: "phone", label: "Phone", width: "w-36", placeholder: "+15551234567", required: true, kind: "phone" },
  { key: "street", label: "Street", width: "w-44" },
  { key: "city", label: "City", width: "w-32" },
  { key: "state", label: "State", width: "w-16" },
  { key: "zipcode", label: "Zip", width: "w-20" },
  { key: "email", label: "Email", width: "w-48", kind: "email" },
  { key: "dob", label: "Date of birth", width: "w-36", placeholder: "1980-05-14", kind: "date" },
]

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** A non-negative amount or distance, as the import tidies it ("1113.14", "8.46", "30"). */
const PLAIN_NUMBER = /^\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/

export function isValidDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Same rule the server uses: "8:30", "08:30" or "8:30 PM". */
export function isValidTime(v: string): boolean {
  const m = v.trim().match(TIME)
  if (!m) return false
  const h = Number(m[1])
  const min = Number(m[2])
  if (m[3]) return h >= 1 && h <= 12 && min <= 59
  return h <= 23 && min <= 59
}

export function isValidPhone(v: string): boolean {
  const digits = v.replace(/\D/g, "")
  return digits.length >= 7 && digits.length <= 15 && /^\+?[\d\s().-]+$/.test(v.trim())
}

/** Problems with one row, keyed by column; empty when the row can be imported. */
export function rowIssues<K extends string>(
  row: Partial<Record<K, string | undefined>>,
  columns: ImportColumn<K>[]
): Partial<Record<K, string>> {
  const issues: Partial<Record<K, string>> = {}
  for (const c of columns) {
    const v = (row[c.key] ?? "").trim()
    if (!v) {
      if (c.required) issues[c.key] = `${c.label} is required`
      continue
    }
    if (c.kind === "date" && !isValidDate(v)) issues[c.key] = "Use YYYY-MM-DD"
    else if (c.kind === "time" && !isValidTime(v)) issues[c.key] = "Use HH:MM or h:mm AM/PM"
    else if (c.kind === "phone" && !isValidPhone(v)) issues[c.key] = "Not a phone number"
    else if (c.kind === "email" && !EMAIL.test(v)) issues[c.key] = "Not an email address"
    else if (c.kind === "number" && (!PLAIN_NUMBER.test(v) || !/\d/.test(v))) issues[c.key] = "Use a number like 113.14"
  }
  return issues
}

/** Trimmed copy of a row, so stray spaces from spreadsheets don't reach the database. */
export function cleanRow<T extends Record<string, string | undefined>>(row: T): T {
  const out = { ...row }
  for (const k of Object.keys(out) as Array<keyof T>) {
    const v = out[k]
    if (typeof v === "string") out[k] = v.trim() as T[keyof T]
  }
  return out
}

/** Trip numbers that appear on more than one row (the server would drop the repeats). */
export function duplicateTripNumbers(rows: Array<{ tripNumber: string }>): Set<string> {
  const seen = new Set<string>()
  const dupes = new Set<string>()
  for (const r of rows) {
    const n = r.tripNumber.trim().toUpperCase()
    if (!n) continue
    if (seen.has(n)) dupes.add(n)
    seen.add(n)
  }
  return dupes
}
