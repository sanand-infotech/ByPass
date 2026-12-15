// Turns an uploaded table (CSV/TSV text, or rows read from an Excel sheet)
// into import rows. Understands our template and the broker exports seen in
// practice: "Trip Number / Pickup Address / Destination Address" (one-line
// addresses) and "Member's First Name / Pickup City / Delivery Address" (split
// addresses). Dates and times are normalised to what the import expects.
// Pure (one relative import of another pure module), so the unit tests can load it directly.

import { parseMiles, parseMoney, tidyNumberCell } from "../trips/trip-money.ts"

// ------------------------------------------------------------ CSV / TSV

/** Parses delimited text. Strips a UTF-8 BOM and detects comma, semicolon or tab. */
export function parseDelimited(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const delimiter = sniffDelimiter(src)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let inQuotes = false
  const endCell = () => {
    row.push(cell.trim())
    cell = ""
  }
  const endRow = () => {
    endCell()
    rows.push(row)
    row = []
  }
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') inQuotes = false
      else cell += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === delimiter) endCell()
    else if (ch === "\r" && src[i + 1] === "\n") {
      endRow()
      i++
    } else if (ch === "\n" || ch === "\r") endRow()
    else cell += ch
  }
  if (cell.length > 0 || row.length > 0) endRow()
  return rows.filter((r) => r.some((c) => c.length > 0))
}

function sniffDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ""
  let best = ","
  let bestCount = 0
  for (const d of [",", ";", "\t"]) {
    let count = 0
    let quoted = false
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted
      else if (ch === d && !quoted) count++
    }
    if (count > bestCount) {
      best = d
      bestCount = count
    }
  }
  return best
}

// ------------------------------------------------------------ headers

/** "Member's First Name" -> "members_first_name", "Trip #" -> "trip". */
export function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

type Aliases = Record<string, string[]>

const TRIP_ALIASES: Aliases = {
  tripNumber: ["trip_number", "tripnumber", "trip", "trip_no", "trip_id", "trip_num"],
  tripDate: ["trip_date", "tripdate", "date", "appointment_date", "appt_date", "service_date", "pickup_date", "date_of_service", "dos"],
  name: ["passenger_name", "name", "passenger", "member_name", "member", "client_name", "patient_name", "rider_name"],
  firstName: ["first_name", "members_first_name", "member_first_name", "passenger_first_name", "firstname"],
  lastName: ["last_name", "members_last_name", "member_last_name", "passenger_last_name", "lastname"],
  memberPhone: ["member_phone", "phone", "mobile", "members_phone_number", "member_phone_number", "phone_number", "passenger_phone", "members_alt_phone", "alt_phone"],
  street: ["pickup_street", "street", "pickup_address", "pickup_address_1", "pickup_address_line_1", "pick_up_address", "pickup_location"],
  street2: ["pickup_address_2", "pickup_address_line_2", "pickup_apt", "pickup_suite"],
  city: ["pickup_city", "city"],
  state: ["pickup_state", "state"],
  zipcode: ["pickup_zipcode", "pickup_zip_code", "pickup_zip", "zipcode", "zip_code", "zip"],
  dropStreet: ["drop_street", "dropoff_street", "drop_off_street", "destination_address", "destination_address_1", "delivery_address", "dropoff_address", "drop_off_address", "drop_address", "destination_street"],
  dropStreet2: ["destination_address_2", "delivery_address_2", "dropoff_address_2", "drop_address_2"],
  dropCity: ["drop_city", "dropoff_city", "drop_off_city", "delivery_city", "destination_city"],
  dropState: ["drop_state", "dropoff_state", "drop_off_state", "delivery_state", "destination_state"],
  dropZipcode: ["drop_zipcode", "dropoff_zipcode", "drop_zip", "dropoff_zip", "delivery_zip_code", "delivery_zip", "destination_zip", "destination_zipcode", "destination_zip_code"],
  pickupTime: ["pickup_time", "pickuptime", "pick_up_time", "time", "pu_time"],
  appointmentTime: ["appointment_time", "appt_time", "appointment"],
  destinationName: ["destination_name", "destination", "delivery_name", "facility", "facility_name"],
  destinationPhone: ["destination_phone", "delivery_phone_number", "delivery_phone", "facility_phone"],
  willCall: ["will_call_flag", "will_call", "willcall"],
  // What the broker pays for the leg (MTM "Trip Cost") and the leg's miles (MTM "Trip Mileage"; older
  // 29-column MTM sheets have "Mileage" only). Bare "rate" is left out on purpose: in a sheet it is as
  // likely a per-mile rate as a trip price, and reading one as the other would misstate revenue.
  tripCost: ["trip_cost", "cost", "trip_price", "price", "trip_amount", "amount", "fare", "trip_fare", "trip_rate"],
  tripMiles: ["trip_mileage", "mileage", "miles", "trip_miles", "distance", "trip_distance"],
}

const PASSENGER_ALIASES: Aliases = {
  name: ["name", "passenger_name", "member_name", "member", "client_name", "patient_name"],
  firstName: TRIP_ALIASES.firstName,
  lastName: TRIP_ALIASES.lastName,
  phone: ["phone", "mobile", "member_phone", "members_phone_number", "member_phone_number", "phone_number", "passenger_phone"],
  street: ["street", "address", "address_1", "address_line_1", "pickup_address", "pickup_street", "home_address"],
  street2: ["address_2", "address_line_2", "apt", "suite", "pickup_address_2"],
  city: ["city", "pickup_city"],
  state: ["state", "pickup_state"],
  zipcode: ["zipcode", "zip_code", "zip", "pickup_zip_code", "pickup_zipcode"],
  email: ["email", "email_address", "e_mail"],
  dob: ["dob", "date_of_birth", "member_dob", "birth_date", "birthdate"],
}

/** Column index per field; fields whose header isn't present are left out. */
function mapHeaders(headers: string[], aliases: Aliases): Record<string, number> {
  const norm = headers.map(normalizeHeader)
  const out: Record<string, number> = {}
  for (const [field, names] of Object.entries(aliases)) {
    for (const n of names) {
      const i = norm.indexOf(n)
      if (i >= 0) {
        out[field] = i
        break
      }
    }
  }
  return out
}

/** The header row: the first of the first 15 rows that names at least two known columns. */
function headerRowIndex(matrix: string[][], aliases: Aliases): number {
  for (let i = 0; i < Math.min(15, matrix.length); i++) {
    if (Object.keys(mapHeaders(matrix[i], aliases)).length >= 2) return i
  }
  return -1
}

export function headerScore(matrix: string[][], kind: "trips" | "passengers"): number {
  const aliases = kind === "trips" ? TRIP_ALIASES : PASSENGER_ALIASES
  const i = headerRowIndex(matrix, aliases)
  return i < 0 ? 0 : Object.keys(mapHeaders(matrix[i], aliases)).length
}

// ------------------------------------------------------------ values

/** "MM/DD/YYYY", "M/D/YY", "YYYY/MM/DD", "YYYY-MM-DD hh:mm" ... -> "YYYY-MM-DD"; unknown text is returned as is. */
export function toIsoDate(v: string): string {
  const s = v.trim()
  if (!s) return ""
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/)
  if (m) return iso(+m[1], +m[2], +m[3]) ?? s
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[ T].*)?$/)
  if (m) {
    let y = +m[3]
    if (m[3].length === 2) y += y < 70 ? 2000 : 1900
    return iso(y, +m[1], +m[2]) ?? s
  }
  return s
}

function iso(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** "08:30 AM", "8:30:00", "0830", "2026-12-08 14:05" -> "HH:MM" (24h); "Will Call" -> "". */
export function toTime(v: string): string {
  const s = v.trim()
  if (!s || /^(will\s*-?\s*call|wc|tbd|n\/?a)$/i.test(s)) return ""
  let m = s.match(/^(?:\d{4}-\d{2}-\d{2}[ T])?(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*([AaPp])\.?\s*[Mm]?\.?$/)
  if (m) {
    let h = +m[1]
    const pm = m[3].toLowerCase() === "p"
    if (h > 12 || h < 1) return s
    if (pm && h < 12) h += 12
    if (!pm && h === 12) h = 0
    return `${String(h).padStart(2, "0")}:${m[2]}`
  }
  m = s.match(/^(?:\d{4}-\d{2}-\d{2}[ T])?(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/)
  if (m && +m[1] <= 23) return `${m[1].padStart(2, "0")}:${m[2]}`
  m = s.match(/^(\d{1,2})(\d{2})$/)
  if (m && +m[1] <= 23 && +m[2] <= 59) return `${m[1].padStart(2, "0")}:${m[2]}`
  return s
}

const US_STATE = /^[A-Za-z]{2}$/
const ZIP = /^\d{5}(?:-\d{4})?$/

/**
 * Splits a one-line US address, "120 N Main St, Apt 4, Austin, TX 78701", into
 * parts. Anything it can't split stays in street, for the preview to fix.
 */
export function splitAddress(line: string): { street: string; city: string; state: string; zipcode: string } {
  const parts = line.split(",").map((p) => p.trim()).filter(Boolean)
  const none = { street: line.trim(), city: "", state: "", zipcode: "" }
  if (parts.length < 2) return none
  let state = ""
  let zipcode = ""
  let last = parts[parts.length - 1]
  if (ZIP.test(last) && parts.length >= 3 && US_STATE.test(parts[parts.length - 2])) {
    zipcode = last
    state = parts[parts.length - 2].toUpperCase()
    parts.splice(-2, 2)
  } else {
    const m = last.match(/^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/)
    if (m) {
      state = m[1].toUpperCase()
      zipcode = m[2]
      parts.pop()
    } else if (US_STATE.test(last)) {
      state = last.toUpperCase()
      parts.pop()
    } else if (ZIP.test(last)) {
      zipcode = last
      parts.pop()
    } else return none
  }
  last = parts.pop() ?? ""
  if (!parts.length) return { street: last, city: "", state, zipcode }
  return { street: parts.join(", "), city: last, state, zipcode }
}

// ------------------------------------------------------------ rows

export type MappedTable<T> = {
  rows: T[]
  /** Headers in the file that nothing was read from (shown so nobody is surprised). */
  unusedHeaders: string[]
  /** Fields the file had no column for. */
  missingFields: string[]
}

type Cells = (field: string) => string

function mapTable<T>(
  matrix: string[][],
  aliases: Aliases,
  build: (cell: Cells) => T | null
): MappedTable<T> | null {
  const h = headerRowIndex(matrix, aliases)
  if (h < 0) return null
  const headers = matrix[h]
  const idx = mapHeaders(headers, aliases)
  const used = new Set(Object.values(idx))
  const rows: T[] = []
  for (const cols of matrix.slice(h + 1)) {
    if (!cols.some((c) => c && c.trim())) continue
    const cell: Cells = (field) => (idx[field] != null ? (cols[idx[field]] ?? "").trim() : "")
    const row = build(cell)
    if (row) rows.push(row)
  }
  return {
    rows,
    unusedHeaders: headers.filter((x, i) => x.trim() && !used.has(i)),
    missingFields: Object.keys(aliases).filter((f) => idx[f] == null),
  }
}

function joinStreet(a: string, b: string): string {
  return b ? `${a} ${b}`.trim() : a
}

function address(cell: Cells, prefix: "" | "drop") {
  const k = (f: string) => (prefix ? `drop${f[0].toUpperCase()}${f.slice(1)}` : f)
  let street = cell(k("street"))
  let city = cell(k("city"))
  let state = cell(k("state"))
  let zipcode = cell(k("zipcode"))
  if (street && !city && !zipcode && street.includes(",")) {
    const split = splitAddress(street)
    street = split.street
    city = split.city
    state ||= split.state
    zipcode ||= split.zipcode
  }
  let line2 = cell(k("street2"))
  // Some exports put "City ST 12345" in "Address 2" instead of an apartment.
  const csz = line2.match(/^(.+?),?\s+([A-Za-z]{2}),?\s+(\d{5}(?:-\d{4})?)$/)
  if (csz && !city && !zipcode) {
    city = csz[1].trim()
    state ||= csz[2].toUpperCase()
    zipcode = csz[3]
    line2 = ""
  }
  return { street: joinStreet(street, line2), city, state, zipcode }
}

function personName(cell: Cells): string {
  return cell("name") || [cell("firstName"), cell("lastName")].filter(Boolean).join(" ")
}

function phone(v: string): string {
  // Spreadsheets drop the "+" and keep a trailing ".0" when a phone was typed as a number.
  return v.replace(/\.0+$/, "")
}

export type TableTripRow = {
  tripNumber: string
  tripDate: string
  name: string
  memberPhone: string
  street: string
  city: string
  state: string
  zipcode: string
  dropStreet: string
  dropCity: string
  dropState: string
  dropZipcode: string
  pickupTime: string
  appointmentTime: string
  destinationName: string
  destinationPhone: string
  /** The leg's price, tidied ("$1,113.14" -> "1113.14"); empty when the sheet has none. */
  tripCost: string
  /** The leg's miles, tidied; empty when the sheet has none. */
  tripMiles: string
}

export function tripsFromTable(matrix: string[][], today: string): MappedTable<TableTripRow> | null {
  return mapTable(matrix, TRIP_ALIASES, (cell) => {
    const tripNumber = cell("tripNumber")
    const pickup = address(cell, "")
    const drop = address(cell, "drop")
    const name = personName(cell)
    if (!tripNumber && !name && !pickup.street) return null
    const willCall = /^(y|yes|true|1)$/i.test(cell("willCall"))
    return {
      tripNumber,
      tripDate: toIsoDate(cell("tripDate")) || today,
      name,
      memberPhone: phone(cell("memberPhone")),
      street: pickup.street,
      city: pickup.city,
      state: pickup.state,
      zipcode: pickup.zipcode,
      dropStreet: drop.street,
      dropCity: drop.city,
      dropState: drop.state,
      dropZipcode: drop.zipcode,
      pickupTime: willCall ? "" : toTime(cell("pickupTime")),
      appointmentTime: toTime(cell("appointmentTime")),
      destinationName: cell("destinationName"),
      destinationPhone: phone(cell("destinationPhone")),
      tripCost: tidyNumberCell(cell("tripCost"), parseMoney),
      tripMiles: tidyNumberCell(cell("tripMiles"), parseMiles),
    }
  })
}

export type TablePassengerRow = {
  name: string
  phone: string
  street: string
  city: string
  state: string
  zipcode: string
  email: string
  dob: string
}

export function passengersFromTable(matrix: string[][]): MappedTable<TablePassengerRow> | null {
  return mapTable(matrix, PASSENGER_ALIASES, (cell) => {
    const name = personName(cell)
    const a = address(cell, "")
    if (!name && !cell("phone")) return null
    return {
      name,
      phone: phone(cell("phone")),
      street: a.street,
      city: a.city,
      state: a.state,
      zipcode: a.zipcode,
      email: cell("email"),
      dob: toIsoDate(cell("dob")),
    }
  })
}

// ------------------------------------------------------------ file types

export const SPREADSHEET_EXTENSIONS = [".xlsx", ".xlsm", ".xltx", ".xltm", ".xlam", ".xls", ".xlsb"]
export const TEXT_EXTENSIONS = [".csv", ".tsv", ".txt"]

/** For <input accept>: every type we read, plus .xls/.xlsb so we can explain how to convert them. */
export const IMPORT_ACCEPT = [
  ...TEXT_EXTENSIONS,
  ...SPREADSHEET_EXTENSIONS,
  "text/csv",
  "text/tab-separated-values",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/vnd.ms-excel.sheet.macroEnabled.12",
  "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
].join(",")

export function extensionOf(fileName: string): string {
  const i = fileName.lastIndexOf(".")
  return i < 0 ? "" : fileName.slice(i).toLowerCase()
}
