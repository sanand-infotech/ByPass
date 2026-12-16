import "server-only"

import type {
  LatLon,
  OlaAutocompletePrediction,
  OlaDirectionsResult,
  OlaDistanceMatrixResult,
  OlaGeocodeResult,
} from "@/lib/ola-maps/types"
import {
  inTypedPlace,
  mapPeliasPredictions,
  mapPeliasResults,
  mapValhallaMatrix,
  mapValhallaRoute,
  preferHomeCountry,
  splitAddress,
  townQueries,
  townResult,
  type PeliasResponse,
  type ValhallaMatrix,
  type ValhallaRoute,
} from "@/lib/maps/stadia-mappers"

// Stadia Maps: worldwide geocoding (Pelias), routing and matrix (Valhalla).
// Used for US operations, where Ola Maps (India only) has no data.
const STADIA_API = "https://api.stadiamaps.com"

export function getStadiaApiKey(): string | null {
  return (
    process.env.STADIA_MAPS_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_STADIA_MAPS_API_KEY?.trim() ||
    null
  )
}

/**
 * The operating country (ISO code) whose addresses come first, default India. Searches also look
 * worldwide, so places abroad still resolve. `MAP_COUNTRY=` (empty) searches worldwide only.
 */
function searchCountry(): string | undefined {
  const raw = process.env.MAP_COUNTRY
  if (raw === undefined) return "IN"
  return raw.trim() || undefined
}

export type SearchOptions = {
  language?: string
  /**
   * A person sees the results and picks one (the address boxes and the map picker): results in the
   * town they typed go first, in India or abroad. Lookups nobody checks (imports, trips saved
   * without a pin) leave it off.
   */
  interactive?: boolean
}

async function stadiaFetch<T>(
  path: string,
  options?: { params?: Record<string, string | number | undefined>; body?: unknown }
): Promise<T> {
  const key = getStadiaApiKey()
  if (!key) throw new Error("Stadia Maps is not configured. Set STADIA_MAPS_API_KEY on the server.")

  const url = new URL(`${STADIA_API}${path}`)
  url.searchParams.set("api_key", key)
  for (const [k, v] of Object.entries(options?.params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v))
  }

  const res = await fetch(url.toString(), {
    method: options?.body ? "POST" : "GET",
    headers: options?.body ? { "Content-Type": "application/json" } : undefined,
    body: options?.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    // The key travels in the URL: never echo the URL, only the status and body.
    throw new Error(`Stadia Maps API error (${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`)
  }
  return (await res.json()) as T
}

export async function stadiaGeocode(address: string, opts?: SearchOptions): Promise<OlaGeocodeResult[]> {
  const text = address.trim()
  if (!text) return []
  const country = searchCountry()
  const search = (boundary?: string) =>
    stadiaFetch<PeliasResponse>("/geocoding/v1/search", {
      params: { text, size: 5, lang: opts?.language ?? "en", "boundary.country": boundary },
    })
  if (!country) return mapPeliasResults(await search())
  const [home, world] = await Promise.all([search(country), search().catch(() => null)])
  if (!opts?.interactive) return mapPeliasResults(preferHomeCountry(home, world, country, "search"))

  // Same-named streets elsewhere are worse than useless: results in the typed town go first, and when
  // there are none the town itself does, so the map opens there and the exact spot can be clicked.
  const features = preferHomeCountry(home, world, country, "autocomplete").features ?? []
  const typed = splitAddress(text)
  if (!typed) return mapPeliasResults({ features })
  const inTown = features.filter((f) => inTypedPlace(f, typed))
  if (inTown.length > 0) return mapPeliasResults({ features: [...inTown, ...features.filter((f) => !inTown.includes(f))] })
  for (const q of townQueries(typed)) {
    const town = townResult(
      await stadiaFetch<PeliasResponse>("/geocoding/v1/search", { params: { text: q, size: 5, lang: opts?.language ?? "en" } }).catch(() => null),
      typed
    )
    if (town) return [town, ...mapPeliasResults({ features })]
  }
  return mapPeliasResults({ features })
}

export async function stadiaReverseGeocode(
  lat: number,
  lon: number,
  opts?: { language?: string }
): Promise<OlaGeocodeResult[]> {
  const data = await stadiaFetch<PeliasResponse>("/geocoding/v1/reverse", {
    params: { "point.lat": lat, "point.lon": lon, size: 3, lang: opts?.language ?? "en" },
  })
  return mapPeliasResults(data)
}

export async function stadiaAutocomplete(
  input: string,
  opts?: SearchOptions & { location?: LatLon }
): Promise<OlaAutocompletePrediction[]> {
  const text = input.trim()
  if (!text) return []
  const country = searchCountry()
  const complete = (boundary?: string) =>
    stadiaFetch<PeliasResponse>("/geocoding/v1/autocomplete", {
      params: {
        text,
        size: 8,
        lang: opts?.language ?? "en",
        "boundary.country": boundary,
        "focus.point.lat": opts?.location?.lat,
        "focus.point.lon": opts?.location?.lon,
      },
    })
  if (!country) return mapPeliasPredictions(await complete())
  const [home, world] = await Promise.all([complete(country), complete().catch(() => null)])
  return mapPeliasPredictions(preferHomeCountry(home, world, country, "autocomplete"))
}

export async function stadiaDirections(
  origin: LatLon,
  destination: LatLon,
  opts?: { waypoints?: LatLon[]; mode?: "driving" | "walking" | "two-wheeler" }
): Promise<OlaDirectionsResult | null> {
  const stops = [origin, ...(opts?.waypoints ?? []), destination]
  const costing = opts?.mode === "walking" ? "pedestrian" : opts?.mode === "two-wheeler" ? "motor_scooter" : "auto"
  const data = await stadiaFetch<ValhallaRoute>("/route/v1", {
    body: { locations: stops.map((p) => ({ lat: p.lat, lon: p.lon })), costing, units: "miles" },
  })
  return mapValhallaRoute(data, stops)
}

export async function stadiaDistanceMatrix(origins: LatLon[], destinations: LatLon[]): Promise<OlaDistanceMatrixResult> {
  if (origins.length === 0 || destinations.length === 0) return { rows: [] }
  const data = await stadiaFetch<ValhallaMatrix>("/matrix/v1", {
    body: {
      sources: origins.map((p) => ({ lat: p.lat, lon: p.lon })),
      targets: destinations.map((p) => ({ lat: p.lat, lon: p.lon })),
      costing: "auto",
      units: "miles",
    },
  })
  return mapValhallaMatrix(data)
}
