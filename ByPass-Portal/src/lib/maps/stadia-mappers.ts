// Pure mapping from Stadia Maps responses to the portal's map types (the same shapes the
// Ola client returns), so every caller keeps working whichever provider answered.
// Geocoding is Pelias (GeoJSON features); routing and matrix are Valhalla.
// Relative .ts imports only, so the unit tests load this file directly.

import { decodePolyline, encodePolyline } from "../ola-maps/polyline.ts"
import type {
  LatLon,
  OlaAutocompletePrediction,
  OlaDirectionsLeg,
  OlaDirectionsResult,
  OlaDistanceMatrixCell,
  OlaDistanceMatrixResult,
  OlaGeocodeResult,
} from "../ola-maps/types.ts"

const MILES_TO_METERS = 1609.344

export type PeliasFeature = {
  geometry?: { coordinates?: unknown }
  properties?: {
    gid?: string
    id?: string
    label?: string
    name?: string
    housenumber?: string
    street?: string
    postalcode?: string
    locality?: string
    localadmin?: string
    borough?: string
    neighbourhood?: string
    county?: string
    region?: string
    region_a?: string
    country?: string
    country_a?: string
    country_code?: string
    /** 0..1, how well the feature matches the search text (search only, not autocomplete). */
    confidence?: number
    /** What the feature is: "address", "street", "venue", "locality"… */
    layer?: string
  }
}

export type PeliasResponse = { features?: PeliasFeature[] }

function coords(f: PeliasFeature): LatLon | null {
  const c = f.geometry?.coordinates
  if (!Array.isArray(c) || c.length < 2) return null
  const lon = Number(c[0])
  const lat = Number(c[1])
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null
}

export function mapPeliasFeature(f: PeliasFeature): OlaGeocodeResult | null {
  const pt = coords(f)
  if (!pt) return null
  const p = f.properties ?? {}
  const street = [p.housenumber, p.street].filter(Boolean).join(" ").trim() || p.name || ""
  return {
    placeId: p.gid ?? p.id ?? `${pt.lat},${pt.lon}`,
    formattedAddress: p.label ?? p.name ?? "",
    name: p.name ?? p.label ?? "",
    lat: pt.lat,
    lon: pt.lon,
    street,
    city: p.locality ?? p.localadmin ?? p.borough ?? "",
    county: p.county ?? "",
    // Two-letter state ("IA") like the rest of the portal stores, when Pelias has it.
    state: p.region_a ?? p.region ?? "",
    zipcode: p.postalcode ?? "",
    country: p.country_code ?? p.country_a ?? p.country ?? "",
  }
}

export function mapPeliasResults(data: PeliasResponse | null | undefined): OlaGeocodeResult[] {
  return (data?.features ?? []).map(mapPeliasFeature).filter((r): r is OlaGeocodeResult => r !== null)
}

export function mapPeliasPredictions(data: PeliasResponse | null | undefined): OlaAutocompletePrediction[] {
  return mapPeliasResults(data).map((r) => {
    const secondary = [r.city, [r.state, r.zipcode].filter(Boolean).join(" ")].filter(Boolean).join(", ")
    return {
      placeId: r.placeId,
      description: r.formattedAddress || r.name,
      mainText: r.street || r.name || r.formattedAddress,
      secondaryText: secondary,
      lat: r.lat,
      lon: r.lon,
    }
  })
}

function featureKey(f: PeliasFeature): string {
  const c = f.geometry?.coordinates
  return f.properties?.gid ?? f.properties?.id ?? (Array.isArray(c) ? c.join(",") : JSON.stringify(f.properties ?? {}))
}

function inCountry(f: PeliasFeature, country: string): boolean {
  const p = f.properties ?? {}
  const code = (p.country_code ?? "").toUpperCase()
  const a3 = (p.country_a ?? "").toUpperCase()
  const want = country.toUpperCase()
  // country_code is ISO-2 ("US"); country_a is ISO-3 ("USA").
  return code === want || a3 === want || (want === "US" && a3 === "USA")
}

/**
 * Combines a search limited to the operating country (`home`) with the same search worldwide
 * (`world`), so addresses abroad (a tester outside the US, a trip across a border) still resolve
 * while home addresses keep priority:
 * - `mode: "search"` (one best answer wanted): home results, unless there are none or the best
 *   worldwide match lies outside the country and matches the text clearly better.
 * - `mode: "autocomplete"` (a list of suggestions): home suggestions first, then worldwide ones
 *   from other countries, without duplicates, up to `limit`.
 */
export function preferHomeCountry(
  home: PeliasResponse | null | undefined,
  world: PeliasResponse | null | undefined,
  country: string,
  mode: "search" | "autocomplete",
  limit = 8
): PeliasResponse {
  const homeF = home?.features ?? []
  const worldF = (world?.features ?? []).filter((f) => !inCountry(f, country))
  if (mode === "search") {
    if (homeF.length === 0) return { features: world?.features ?? [] }
    const bestHome = homeF[0]?.properties?.confidence ?? 0
    const bestWorld = worldF[0]?.properties?.confidence ?? 0
    // A clearly better match abroad means the address really is abroad; the US filter only
    // found a look-alike (a same-named street in another state).
    if (worldF.length > 0 && bestWorld >= bestHome + 0.2) return { features: [...worldF, ...homeF] }
    return { features: homeF }
  }
  const seen = new Set<string>()
  const out: PeliasFeature[] = []
  for (const f of [...homeF, ...worldF]) {
    const k = featureKey(f)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(f)
    if (out.length >= limit) break
  }
  return { features: out }
}

export type TypedAddress = {
  street: string
  /** What follows the street: area, town, state, country. */
  places: string[]
  zipcode: string
}

/** Splits "12 Main St, Canton, MA 02021", or null when there is nothing after the street. */
export function splitAddress(text: string): TypedAddress | null {
  const parts = text.split(",").map((s) => s.trim()).filter(Boolean)
  let zipcode = ""
  const last = parts.at(-1)?.match(/^(.*?)\s*\b(\d{4,6}(?:-\d{4})?)$/)
  if (parts.length > 1 && last) {
    zipcode = last[2]
    parts.splice(-1, 1, ...(last[1].trim() ? [last[1].trim()] : []))
  }
  return parts.length > 1 ? { street: parts[0], places: parts.slice(1), zipcode } : null
}

export const plain = (s: string | undefined) => (s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()

/** Whether a result is a street, building or venue in one of the places typed after the street (not the place itself). */
export function inTypedPlace(f: PeliasFeature, typed: TypedAddress): boolean {
  const p = f.properties ?? {}
  if (/^(neighbourhood|borough|locality|localadmin|county|macrocounty|region|macroregion|country|postalcode)$/.test(p.layer ?? "")) return false
  const places = typed.places.map(plain)
  return [p.locality, p.localadmin, p.borough, p.neighbourhood].some((v) => !!v && places.includes(plain(v)))
}

/** Searches that find just the town of a typed address, most specific first. */
export function townQueries(typed: TypedAddress): string[] {
  const n = typed.places.length
  return n > 2 ? [typed.places.slice(-3).join(", "), typed.places.slice(-2).join(", ")] : [typed.places.join(", ")]
}

/** The town from a townQueries search, carrying the street as typed; null when none of them is the town. */
export function townResult(data: PeliasResponse | null | undefined, typed: TypedAddress): OlaGeocodeResult | null {
  const places = typed.places.map(plain)
  const town = (data?.features ?? []).find(
    (f) => /^(locality|localadmin|borough)$/.test(f.properties?.layer ?? "") && places.includes(plain(f.properties?.name))
  )
  const hit = town ? mapPeliasFeature(town) : null
  if (!hit) return null
  const before = typed.places.slice(0, places.indexOf(plain(town?.properties?.name)))
  return { ...hit, street: [typed.street, ...before].join(", "), city: hit.city || hit.name, zipcode: typed.zipcode, approximate: true }
}

export type ValhallaRoute = {
  trip?: {
    legs?: Array<{ shape?: string; summary?: { length?: number; time?: number } }>
    summary?: {
      length?: number
      time?: number
      min_lat?: number
      min_lon?: number
      max_lat?: number
      max_lon?: number
    }
  }
}

/**
 * Valhalla route (requested with `units: "miles"`) to the portal's directions result.
 * Valhalla shapes are precision-6 polylines; the result re-encodes them at precision 5,
 * which is what every existing consumer of `encodedPolyline` decodes.
 */
export function mapValhallaRoute(
  data: ValhallaRoute | null | undefined,
  stops: LatLon[]
): OlaDirectionsResult | null {
  const trip = data?.trip
  if (!trip || !Array.isArray(trip.legs) || trip.legs.length === 0) return null

  const points: LatLon[] = []
  const legs: OlaDirectionsLeg[] = trip.legs.map((leg, i) => {
    const shape = decodePolyline(leg.shape ?? "", 6)
    // Legs share their joining point; keep it once.
    points.push(...(points.length > 0 ? shape.slice(1) : shape))
    const miles = Number(leg.summary?.length ?? 0)
    return {
      distanceMeters: Math.round(miles * MILES_TO_METERS),
      durationSeconds: Math.round(Number(leg.summary?.time ?? 0)),
      startLocation: shape[0] ?? stops[i] ?? stops[0],
      endLocation: shape[shape.length - 1] ?? stops[i + 1] ?? stops[stops.length - 1],
    }
  })

  const totalMiles =
    Number(trip.summary?.length) ||
    trip.legs.reduce((s, l) => s + Number(l.summary?.length ?? 0), 0)
  const totalSeconds = Math.round(
    Number(trip.summary?.time) || legs.reduce((s, l) => s + l.durationSeconds, 0)
  )
  const s = trip.summary
  const hasBounds = [s?.min_lat, s?.min_lon, s?.max_lat, s?.max_lon].every((v) => Number.isFinite(Number(v)))

  return {
    summary: "",
    distanceMeters: Math.round(totalMiles * MILES_TO_METERS),
    distanceMiles: Number(totalMiles.toFixed(2)),
    durationSeconds: totalSeconds,
    durationMinutes: Math.round(totalSeconds / 60),
    encodedPolyline: encodePolyline(points, 5),
    points,
    legs,
    bounds: hasBounds
      ? {
          northeast: { lat: Number(s?.max_lat), lon: Number(s?.max_lon) },
          southwest: { lat: Number(s?.min_lat), lon: Number(s?.min_lon) },
        }
      : null,
  }
}

export type ValhallaMatrix = {
  sources_to_targets?: Array<Array<{ distance?: number | null; time?: number | null }>>
}

/** Valhalla matrix (requested with `units: "miles"`) to rows of cells, origin by destination. */
export function mapValhallaMatrix(data: ValhallaMatrix | null | undefined): OlaDistanceMatrixResult {
  const rows: OlaDistanceMatrixCell[][] = (data?.sources_to_targets ?? []).map((row, originIndex) =>
    row.map((cell, destinationIndex) => {
      const reachable = cell.distance != null && cell.time != null
      const miles = Number(cell.distance ?? 0)
      return {
        originIndex,
        destinationIndex,
        distanceMeters: Math.round(miles * MILES_TO_METERS),
        distanceMiles: Number(miles.toFixed(2)),
        durationSeconds: Math.round(Number(cell.time ?? 0)),
        status: reachable ? "OK" : "ZERO_RESULTS",
      }
    })
  )
  return { rows }
}
