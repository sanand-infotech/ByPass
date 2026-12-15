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
