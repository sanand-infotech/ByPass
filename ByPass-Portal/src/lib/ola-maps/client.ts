import "server-only"

import {
  getStadiaApiKey,
  stadiaAutocomplete,
  stadiaDirections,
  stadiaDistanceMatrix,
  stadiaGeocode,
  stadiaReverseGeocode,
} from "@/lib/maps/stadia"
import { splitAddress, townQueries } from "@/lib/maps/stadia-mappers"
import { addressInTypedTown, townFrom } from "@/lib/maps/typed-town"

import { decodePolyline } from "./polyline"
import type {
  LatLon,
  OlaAutocompletePrediction,
  OlaDirectionsLeg,
  OlaDirectionsResult,
  OlaDistanceMatrixCell,
  OlaDistanceMatrixResult,
  OlaGeocodeResult,
} from "./types"

const OLA_BASE_URL = "https://api.olamaps.io"
const OLA_OAUTH_TOKEN_URL =
  "https://account.olamaps.io/realms/olamaps/protocol/openid-connect/token"
const METERS_TO_MILES = 0.000621371

export function getOlaServerApiKey(): string | null {
  return (
    process.env.OLA_MAPS_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY?.trim() ||
    null
  )
}

/**
 * Which service answers geocoding, routing and the base map. ByPass runs in India, where Ola Maps
 * is the better source, so Ola is used whenever it is configured; Stadia (worldwide) only when
 * `MAP_PROVIDER=stadia` or when Ola has no credentials and a Stadia key is set.
 * `MAP_PROVIDER=ola` forces Ola.
 */
export function mapProvider(): "stadia" | "ola" {
  const forced = process.env.MAP_PROVIDER?.trim().toLowerCase()
  if (forced === "ola") return "ola"
  if (forced === "stadia") return "stadia"
  if (hasOlaMapsCredentials()) return "ola"
  return getStadiaApiKey() ? "stadia" : "ola"
}

/** True when the active map provider can answer (geocode, route): what callers should check. */
export function hasMapServiceCredentials(): boolean {
  return mapProvider() === "stadia" ? Boolean(getStadiaApiKey()) : hasOlaMapsCredentials()
}

export function hasOlaMapsCredentials(): boolean {
  return Boolean(
    getOlaServerApiKey() ||
      (process.env.OLA_MAPS_CLIENT_ID?.trim() && process.env.OLA_MAPS_CLIENT_SECRET?.trim())
  )
}

let cachedOAuthToken: { token: string; expiresAt: number } | null = null

async function getOlaBearerToken(): Promise<string | null> {
  const clientId = process.env.OLA_MAPS_CLIENT_ID?.trim()
  const clientSecret = process.env.OLA_MAPS_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) return null

  const now = Date.now()
  if (cachedOAuthToken && cachedOAuthToken.expiresAt - 30_000 > now) {
    return cachedOAuthToken.token
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "openid",
    client_id: clientId,
    client_secret: clientSecret,
  })

  const res = await fetch(OLA_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  })

  if (!res.ok) return null
  const json = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!json.access_token) return null

  cachedOAuthToken = {
    token: json.access_token,
    expiresAt: now + Math.max(60, Number(json.expires_in ?? 300)) * 1000,
  }
  return cachedOAuthToken.token
}

export async function fetchOlaServer(
  urlOrPath: string,
  options?: {
    method?: "GET" | "POST"
    params?: Record<string, string | number | boolean | undefined>
    body?: unknown
  }
): Promise<Response> {
  const url = urlOrPath.startsWith("http")
    ? new URL(urlOrPath)
    : new URL(`${OLA_BASE_URL}${urlOrPath}`)

  const headers: Record<string, string> = {
    "X-Request-Id": crypto.randomUUID(),
    ...(options?.body ? { "Content-Type": "application/json" } : {}),
  }

  const apiKey = getOlaServerApiKey()
  if (apiKey) {
    url.searchParams.set("api_key", apiKey)
  } else {
    const bearer = await getOlaBearerToken()
    if (!bearer) {
      throw new Error(
        "Ola Maps credentials not configured. Set OLA_MAPS_API_KEY (or OLA_MAPS_CLIENT_ID + OLA_MAPS_CLIENT_SECRET) in .env.local."
      )
    }
    headers.Authorization = `Bearer ${bearer}`
  }

  if (options?.params) {
    for (const [k, v] of Object.entries(options.params)) {
      if (v !== undefined && v !== "") {
        url.searchParams.set(k, String(v))
      }
    }
  }

  return fetch(url.toString(), {
    method: options?.method ?? "GET",
    headers,
    body: options?.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  })
}

async function olaFetch<T>(
  path: string,
  options?: {
    method?: "GET" | "POST"
    params?: Record<string, string | number | boolean | undefined>
    body?: unknown
  }
): Promise<T> {
  const res = await fetchOlaServer(path, options)

  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(
      `Ola Maps API error (${res.status} ${res.statusText})${text ? `: ${text.slice(0, 240)}` : ""}`
    )
  }

  return (await res.json()) as T
}

function pickComponent(
  components: Array<{ long_name?: string; short_name?: string; types?: string[] }> | undefined,
  targetTypes: string[],
  preferShort = false
): string {
  if (!components) return ""
  for (const type of targetTypes) {
    const match = components.find((c) => c.types?.includes(type))
    if (match) {
      return (preferShort ? match.short_name : match.long_name) ?? match.long_name ?? ""
    }
  }
  return ""
}

type RawGeocodeItem = {
  place_id?: string
  formatted_address?: string
  name?: string
  geometry?: { location?: { lat?: number; lng?: number } }
  address_components?: Array<{ long_name?: string; short_name?: string; types?: string[] }>
}

function mapGeocodeItem(item: RawGeocodeItem): OlaGeocodeResult | null {
  const lat = Number(item.geometry?.location?.lat)
  const lon = Number(item.geometry?.location?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

  const comps = item.address_components
  const streetNumber = pickComponent(comps, ["street_number"])
  const route = pickComponent(comps, ["route", "street_address", "sublocality_level_2"])
  const street = [streetNumber, route].filter(Boolean).join(" ").trim() || item.name || ""
  const city = pickComponent(comps, ["locality", "administrative_area_level_3", "sublocality"])
  const county = pickComponent(comps, ["administrative_area_level_2"])
  const state = pickComponent(comps, ["administrative_area_level_1"], true)
  const zipcode = pickComponent(comps, ["postal_code"])
  const country = pickComponent(comps, ["country"])

  return {
    placeId: item.place_id ?? `${lat},${lon}`,
    formattedAddress: item.formatted_address ?? "",
    name: item.name ?? item.formatted_address ?? "",
    lat,
    lon,
    street,
    city,
    county,
    state,
    zipcode,
    country,
  }
}

export async function olaGeocode(
  address: string,
  opts?: { language?: string; interactive?: boolean }
): Promise<OlaGeocodeResult[]> {
  if (mapProvider() === "stadia") return stadiaGeocode(address, opts)
  const trimmed = address.trim()
  if (!trimmed) return []

  const search = async (text: string): Promise<OlaGeocodeResult[]> => {
    const data = await olaFetch<{
      geocodingResults?: RawGeocodeItem[]
      results?: RawGeocodeItem[]
    }>("/places/v1/geocode", { params: { address: text, language: opts?.language ?? "en" } })
    const raw = data.geocodingResults ?? data.results ?? []
    return raw.map(mapGeocodeItem).filter((r): r is OlaGeocodeResult => r !== null)
  }
  const results = await search(trimmed)
  const typed = opts?.interactive ? splitAddress(trimmed) : null
  if (!typed) return results

  // A same-named street elsewhere is no help: results in the typed town go first, and when there are
  // none the town itself does, so the map opens there and the exact spot can be clicked.
  const inTown = results.filter((r) => addressInTypedTown(r, typed))
  if (inTown.length > 0) return [...inTown, ...results.filter((r) => !inTown.includes(r))]
  for (const q of townQueries(typed)) {
    const town = townFrom(await search(q).catch(() => []), typed)
    if (town) return [town, ...results]
  }
  // Ola only covers India: a place it can't find may be abroad.
  const abroad = getStadiaApiKey() ? await stadiaGeocode(trimmed, opts).catch(() => []) : []
  return [...abroad, ...results]
}

export async function olaReverseGeocode(
  lat: number,
  lon: number,
  opts?: { language?: string }
): Promise<OlaGeocodeResult[]> {
  if (mapProvider() === "stadia") return stadiaReverseGeocode(lat, lon, opts)
  const data = await olaFetch<{
    results?: RawGeocodeItem[]
    geocodingResults?: RawGeocodeItem[]
  }>("/places/v1/reverse-geocode", {
    params: {
      latlng: `${lat},${lon}`,
      language: opts?.language ?? "en",
    },
  })

  const raw = data.results ?? data.geocodingResults ?? []
  return raw.map(mapGeocodeItem).filter((r): r is OlaGeocodeResult => r !== null)
}

export async function olaAutocomplete(
  input: string,
  opts?: { location?: LatLon; radius?: number; language?: string; interactive?: boolean }
): Promise<OlaAutocompletePrediction[]> {
  if (mapProvider() === "stadia") return stadiaAutocomplete(input, opts)
  const trimmed = input.trim()
  if (!trimmed) return []

  const data = await olaFetch<{
    predictions?: Array<{
      place_id?: string
      description?: string
      structured_formatting?: { main_text?: string; secondary_text?: string }
      geometry?: { location?: { lat?: number; lng?: number } }
    }>
  }>("/places/v1/autocomplete", {
    params: {
      input: trimmed,
      location: opts?.location ? `${opts.location.lat},${opts.location.lon}` : undefined,
      radius: opts?.radius,
      language: opts?.language ?? "en",
    },
  })

  return (data.predictions ?? []).map((p) => ({
    placeId: p.place_id ?? p.description ?? "",
    description: p.description ?? "",
    mainText: p.structured_formatting?.main_text ?? p.description ?? "",
    secondaryText: p.structured_formatting?.secondary_text ?? "",
    lat: typeof p.geometry?.location?.lat === "number" ? p.geometry.location.lat : null,
    lon: typeof p.geometry?.location?.lng === "number" ? p.geometry.location.lng : null,
  }))
}

export async function olaDirections(
  origin: LatLon,
  destination: LatLon,
  opts?: {
    waypoints?: LatLon[]
    alternatives?: boolean
    trafficMetadata?: boolean
    mode?: "driving" | "walking" | "two-wheeler"
  }
): Promise<OlaDirectionsResult | null> {
  if (mapProvider() === "stadia") return stadiaDirections(origin, destination, opts)
  const waypointsParam =
    opts?.waypoints && opts.waypoints.length > 0
      ? opts.waypoints.map((w) => `${w.lat},${w.lon}`).join("|")
      : undefined

  const data = await olaFetch<{
    routes?: Array<{
      summary?: string
      overview_polyline?: string
      bounds?: {
        northeast?: { lat?: number; lng?: number }
        southwest?: { lat?: number; lng?: number }
      }
      legs?: Array<{
        distance?: number | { value?: number }
        duration?: number | { value?: number }
        start_location?: { lat?: number; lng?: number }
        end_location?: { lat?: number; lng?: number }
        start_address?: string
        end_address?: string
      }>
    }>
  }>("/routing/v1/directions", {
    method: "POST",
    params: {
      origin: `${origin.lat},${origin.lon}`,
      destination: `${destination.lat},${destination.lon}`,
      waypoints: waypointsParam,
      alternatives: opts?.alternatives ?? false,
      traffic_metadata: opts?.trafficMetadata ?? false,
      mode: opts?.mode ?? "driving",
    },
  })

  const route = data.routes?.[0]
  if (!route) return null

  const legs: OlaDirectionsLeg[] = (route.legs ?? []).map((leg) => {
    const distanceMeters =
      typeof leg.distance === "number" ? leg.distance : Number(leg.distance?.value ?? 0)
    const durationSeconds =
      typeof leg.duration === "number" ? leg.duration : Number(leg.duration?.value ?? 0)
    return {
      distanceMeters,
      durationSeconds,
      startLocation: {
        lat: Number(leg.start_location?.lat ?? origin.lat),
        lon: Number(leg.start_location?.lng ?? origin.lon),
      },
      endLocation: {
        lat: Number(leg.end_location?.lat ?? destination.lat),
        lon: Number(leg.end_location?.lng ?? destination.lon),
      },
      startAddress: leg.start_address,
      endAddress: leg.end_address,
    }
  })

  const totalDistanceMeters = legs.reduce((acc, l) => acc + l.distanceMeters, 0)
  const totalDurationSeconds = legs.reduce((acc, l) => acc + l.durationSeconds, 0)
  const encodedPolyline = route.overview_polyline ?? ""
  const points = decodePolyline(encodedPolyline)

  const ne = route.bounds?.northeast
  const sw = route.bounds?.southwest

  return {
    summary: route.summary ?? "",
    distanceMeters: totalDistanceMeters,
    distanceMiles: Number((totalDistanceMeters * METERS_TO_MILES).toFixed(2)),
    durationSeconds: totalDurationSeconds,
    durationMinutes: Math.round(totalDurationSeconds / 60),
    encodedPolyline,
    points,
    legs,
    bounds:
      ne?.lat != null && ne?.lng != null && sw?.lat != null && sw?.lng != null
        ? {
            northeast: { lat: ne.lat, lon: ne.lng },
            southwest: { lat: sw.lat, lon: sw.lng },
          }
        : null,
  }
}

export async function olaDistanceMatrix(
  origins: LatLon[],
  destinations: LatLon[],
  opts?: { basic?: boolean }
): Promise<OlaDistanceMatrixResult> {
  if (origins.length === 0 || destinations.length === 0) {
    return { rows: [] }
  }
  if (mapProvider() === "stadia") return stadiaDistanceMatrix(origins, destinations)

  const endpoint = opts?.basic ? "/routing/v1/distanceMatrix/basic" : "/routing/v1/distanceMatrix"
  const data = await olaFetch<{
    rows?: Array<{
      elements?: Array<{
        distance?: number
        duration?: number
        status?: string
      }>
    }>
  }>(endpoint, {
    params: {
      origins: origins.map((o) => `${o.lat},${o.lon}`).join("|"),
      destinations: destinations.map((d) => `${d.lat},${d.lon}`).join("|"),
    },
  })

  const rows: OlaDistanceMatrixCell[][] = (data.rows ?? []).map((row, originIndex) =>
    (row.elements ?? []).map((el, destinationIndex) => {
      const distanceMeters = Number(el.distance ?? 0)
      return {
        originIndex,
        destinationIndex,
        distanceMeters,
        distanceMiles: Number((distanceMeters * METERS_TO_MILES).toFixed(2)),
        durationSeconds: Number(el.duration ?? 0),
        status: el.status ?? "OK",
      }
    })
  )

  return { rows }
}
