// Every IANA time zone the runtime knows, with its current UTC offset, for the time-zone picker.
// Pure and import-free so node:test can load it.

export type TimeZoneOption = {
  /** IANA id, e.g. "America/Chicago". */
  id: string
  /** Continent or area, e.g. "America". */
  region: string
  /** Human place name, e.g. "Chicago" or "Argentina / Buenos Aires". */
  place: string
  /** Minutes east of UTC right now (accounts for daylight saving). */
  offsetMinutes: number
  /** "UTC−05:00". */
  offsetLabel: string
}

// A safe minimum if the runtime can't list zones (very old browsers).
const FALLBACK_ZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Toronto",
  "America/Vancouver",
  "America/Mexico_City",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Africa/Johannesburg",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
]

// Runtimes list a few zones under their older canonical names. Show the names people search for.
const MODERN_NAMES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Mendoza": "America/Argentina/Mendoza",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Truk": "Pacific/Chuuk",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Enderbury": "Pacific/Kanton",
}

export function allTimeZoneIds(): string[] {
  let ids: string[] = []
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf
    if (supported) ids = supported("timeZone")
  } catch {
    ids = []
  }
  if (ids.length === 0) ids = FALLBACK_ZONES
  const modern = ids.map((id) => {
    const name = MODERN_NAMES[id]
    return name && isValidTimeZone(name) ? name : id
  })
  const unique = [...new Set(modern)]
  return unique.includes("UTC") ? unique : ["UTC", ...unique]
}

export function isValidTimeZone(id: unknown): id is string {
  if (typeof id !== "string" || !id || id.length > 64) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: id })
    return true
  } catch {
    return false
  }
}

/** Offset of `timeZone` from UTC at `at`, in minutes. */
export function zoneOffsetMinutes(timeZone: string, at: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"))
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000)
}

export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "−" : "+"
  const abs = Math.abs(minutes)
  const h = String(Math.floor(abs / 60)).padStart(2, "0")
  const m = String(abs % 60).padStart(2, "0")
  return `UTC${sign}${h}:${m}`
}

/** "America/Argentina/Buenos_Aires" → "Argentina / Buenos Aires"; "UTC" → "UTC". */
export function placeFromZone(id: string): string {
  const parts = id.split("/")
  if (parts.length === 1) return id.replaceAll("_", " ")
  return parts
    .slice(1)
    .map((p) => p.replaceAll("_", " "))
    .join(" / ")
}

/** The city part of a zone, used as a rough location label: "America/New_York" → "New York". */
export function cityFromZone(id: string): string {
  const parts = id.split("/")
  return (parts[parts.length - 1] ?? id).replaceAll("_", " ")
}

export function timeZoneOptions(at: Date = new Date()): TimeZoneOption[] {
  return allTimeZoneIds()
    .map((id) => {
      const offsetMinutes = zoneOffsetMinutes(id, at)
      return {
        id,
        region: id.includes("/") ? id.split("/")[0] : "Other",
        place: placeFromZone(id),
        offsetMinutes,
        offsetLabel: formatOffset(offsetMinutes),
      }
    })
    .sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.id.localeCompare(b.id))
}

/** Case-insensitive search over id, place and offset ("chicago", "kolkata", "+05:30", "utc-5"). */
export function filterTimeZones(options: TimeZoneOption[], query: string): TimeZoneOption[] {
  const q = query.trim().toLowerCase().replaceAll("−", "-").replaceAll("_", " ")
  if (!q) return options
  return options.filter((o) => {
    const offset = o.offsetLabel.toLowerCase().replaceAll("−", "-")
    const compactOffset = offset.replace(/:00$/, "").replace(/([+-])0/, "$1")
    return (
      o.id.toLowerCase().replaceAll("_", " ").includes(q) ||
      o.place.toLowerCase().includes(q) ||
      offset.includes(q) ||
      compactOffset.includes(q)
    )
  })
}
