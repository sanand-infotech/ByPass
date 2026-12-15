// Which saved map points need re-checking. Pure, so the unit tests load it directly.
// Points that are missing, or outside the operating country (MAP_COUNTRY, default India),
// are re-geocoded.

import { parsePoint } from "./suggestions.ts"

/** Rough bounds of the countries we can check. Other countries: only missing points are re-checked. */
const COUNTRY_BOUNDS: Record<string, { minLat: number; maxLat: number; minLon: number; maxLon: number }> = {
  // India including the Andaman and Nicobar Islands and Lakshadweep.
  IN: { minLat: 6, maxLat: 37.5, minLon: 68, maxLon: 97.5 },
  // The US including Alaska, Hawaii and Puerto Rico.
  US: { minLat: 17.5, maxLat: 72, minLon: -180, maxLon: -64 },
}

/** `country` null = no country check (MAP_COUNTRY set empty): only missing points are re-checked. */
export function pointLooksWrong(raw: string | null | undefined, country: string | null = "IN"): boolean {
  const p = parsePoint(raw)
  if (!p) return true
  const b = country ? COUNTRY_BOUNDS[country.toUpperCase()] : undefined
  if (!b) return false
  return p.lat < b.minLat || p.lat > b.maxLat || p.lon < b.minLon || p.lon > b.maxLon
}

/** Whether two saved points are the same place (within about a kilometre). */
export function samePlace(a: string | null | undefined, b: string | null | undefined): boolean {
  const p = parsePoint(a)
  const q = parsePoint(b)
  if (!p || !q) return false
  return Math.abs(p.lat - q.lat) < 0.01 && Math.abs(p.lon - q.lon) < 0.01
}

/** "street, city, state 560001" from a saved address, or "" when there is no street to look up. */
export function addressQuery(raw: unknown): string {
  if (!raw || typeof raw !== "object") return ""
  const a = raw as Record<string, unknown>
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "")
  if (!s("street")) return ""
  return [s("street"), s("city"), [s("state"), s("zipcode")].filter(Boolean).join(" ")].filter(Boolean).join(", ")
}
