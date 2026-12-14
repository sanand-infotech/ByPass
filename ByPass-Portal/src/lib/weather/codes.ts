// Turns Open-Meteo's WMO weather codes into a short label and an icon name, and picks units.
// Pure and import-free so node:test can load it.

export type WeatherIcon = "sun" | "moon" | "partly" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm"

const CODES: Record<number, { label: string; icon: WeatherIcon }> = {
  0: { label: "Clear", icon: "sun" },
  1: { label: "Mostly clear", icon: "partly" },
  2: { label: "Partly cloudy", icon: "partly" },
  3: { label: "Overcast", icon: "cloud" },
  45: { label: "Fog", icon: "fog" },
  48: { label: "Freezing fog", icon: "fog" },
  51: { label: "Light drizzle", icon: "drizzle" },
  53: { label: "Drizzle", icon: "drizzle" },
  55: { label: "Heavy drizzle", icon: "drizzle" },
  56: { label: "Freezing drizzle", icon: "drizzle" },
  57: { label: "Freezing drizzle", icon: "drizzle" },
  61: { label: "Light rain", icon: "rain" },
  63: { label: "Rain", icon: "rain" },
  65: { label: "Heavy rain", icon: "rain" },
  66: { label: "Freezing rain", icon: "rain" },
  67: { label: "Freezing rain", icon: "rain" },
  71: { label: "Light snow", icon: "snow" },
  73: { label: "Snow", icon: "snow" },
  75: { label: "Heavy snow", icon: "snow" },
  77: { label: "Snow grains", icon: "snow" },
  80: { label: "Rain showers", icon: "rain" },
  81: { label: "Rain showers", icon: "rain" },
  82: { label: "Violent rain showers", icon: "rain" },
  85: { label: "Snow showers", icon: "snow" },
  86: { label: "Heavy snow showers", icon: "snow" },
  95: { label: "Thunderstorm", icon: "storm" },
  96: { label: "Thunderstorm with hail", icon: "storm" },
  99: { label: "Thunderstorm with hail", icon: "storm" },
}

export function describeWeather(code: number | null | undefined, isDay = true): { label: string; icon: WeatherIcon } {
  const found = typeof code === "number" ? CODES[code] : undefined
  if (!found) return { label: "Weather", icon: "cloud" }
  if (!isDay && found.icon === "sun") return { label: found.label, icon: "moon" }
  return found
}

/** Fahrenheit for orgs that measure in miles (US-style), Celsius otherwise. */
export function temperatureUnitFor(distanceUnit: "mile" | "km" | null | undefined): "fahrenheit" | "celsius" {
  return distanceUnit === "km" ? "celsius" : "fahrenheit"
}

export function windUnitFor(distanceUnit: "mile" | "km" | null | undefined): "mph" | "kmh" {
  return distanceUnit === "km" ? "kmh" : "mph"
}

export type CurrentWeather = {
  temperature: number
  apparent: number | null
  high: number | null
  low: number | null
  windSpeed: number | null
  code: number | null
  isDay: boolean
  temperatureUnit: "fahrenheit" | "celsius"
  windUnit: "mph" | "kmh"
}

/** Parses Open-Meteo's forecast response; null when the shape isn't what we expect. */
export function parseOpenMeteo(
  json: unknown,
  units: { temperatureUnit: "fahrenheit" | "celsius"; windUnit: "mph" | "kmh" }
): CurrentWeather | null {
  if (!json || typeof json !== "object") return null
  const j = json as {
    current?: Record<string, unknown>
    daily?: { temperature_2m_max?: unknown[]; temperature_2m_min?: unknown[] }
  }
  const c = j.current
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
  const temperature = num(c?.temperature_2m)
  if (temperature === null) return null
  return {
    temperature,
    apparent: num(c?.apparent_temperature),
    high: num(j.daily?.temperature_2m_max?.[0]),
    low: num(j.daily?.temperature_2m_min?.[0]),
    windSpeed: num(c?.wind_speed_10m),
    code: num(c?.weather_code),
    isDay: c?.is_day !== 0,
    ...units,
  }
}

export type GeoPlace = {
  name: string
  region: string | null
  country: string | null
  countryCode: string | null
  latitude: number
  longitude: number
  timeZone: string | null
}

/** Parses Open-Meteo's geocoding response. */
export function parseGeocoding(json: unknown): GeoPlace[] {
  const results = (json as { results?: unknown[] } | null)?.results
  if (!Array.isArray(results)) return []
  const out: GeoPlace[] = []
  for (const r of results) {
    const o = r as Record<string, unknown>
    const lat = o.latitude
    const lon = o.longitude
    if (typeof o.name !== "string" || typeof lat !== "number" || typeof lon !== "number") continue
    out.push({
      name: o.name,
      region: typeof o.admin1 === "string" ? o.admin1 : null,
      country: typeof o.country === "string" ? o.country : null,
      countryCode: typeof o.country_code === "string" ? o.country_code : null,
      latitude: lat,
      longitude: lon,
      timeZone: typeof o.timezone === "string" ? o.timezone : null,
    })
  }
  return out
}

export function placeLabel(p: { name?: string | null; city?: string | null; region: string | null; country: string | null }): string {
  return [p.name ?? p.city, p.region, p.country].filter((s) => s && String(s).trim()).join(", ")
}
