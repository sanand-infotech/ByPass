import "server-only"

import { parseGeocoding, parseOpenMeteo, temperatureUnitFor, windUnitFor, type CurrentWeather, type GeoPlace } from "@/lib/weather/codes"

// Weather and place search come from Open-Meteo (open-meteo.com): free, no API key, no account. Only the
// organization's coordinates or the typed city name are sent; nothing about users or trips.
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"

/** Current weather at the org's location. Cached for 15 minutes; null when the service can't be reached. */
export async function getCurrentWeather(
  latitude: number,
  longitude: number,
  distanceUnit: "mile" | "km"
): Promise<CurrentWeather | null> {
  const units = { temperatureUnit: temperatureUnitFor(distanceUnit), windUnit: windUnitFor(distanceUnit) }
  const params = new URLSearchParams({
    latitude: latitude.toFixed(3),
    longitude: longitude.toFixed(3),
    current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m",
    daily: "temperature_2m_max,temperature_2m_min",
    forecast_days: "1",
    timezone: "auto",
    temperature_unit: units.temperatureUnit,
    wind_speed_unit: units.windUnit,
  })
  try {
    const res = await fetch(`${FORECAST_URL}?${params}`, {
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    return parseOpenMeteo(await res.json(), units)
  } catch {
    return null
  }
}

/** City search for the organization profile's location picker. */
export async function searchPlaces(query: string): Promise<GeoPlace[]> {
  const name = query.trim().slice(0, 80)
  if (name.length < 2) return []
  const params = new URLSearchParams({ name, count: "8", language: "en", format: "json" })
  try {
    const res = await fetch(`${GEOCODING_URL}?${params}`, {
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    return parseGeocoding(await res.json())
  } catch {
    return []
  }
}
