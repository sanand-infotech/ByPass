// The viewer's approximate location from Vercel's IP geolocation headers (set on every request at
// the edge, no lookup service). Home uses it for weather until the owner saves the organization's
// location. Pure and import-free so node:test can load it.

export type ApproxLocation = {
  latitude: number
  longitude: number
  city: string | null
  region: string | null
  country: string | null
}

function decode(value: string | null): string | null {
  if (!value) return null
  try {
    const text = decodeURIComponent(value).trim()
    return text || null
  } catch {
    return value.trim() || null
  }
}

/**
 * Reads x-vercel-ip-latitude / -longitude / -city / -country-region / -country. Coordinates are rounded
 * to one decimal (about 10 km): enough for the weather, and no more precise than needed.
 */
export function approxLocationFromHeaders(get: (name: string) => string | null): ApproxLocation | null {
  const lat = Number(get("x-vercel-ip-latitude"))
  const lon = Number(get("x-vercel-ip-longitude"))
  if (!get("x-vercel-ip-latitude") || !get("x-vercel-ip-longitude")) return null
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  if (lat === 0 && lon === 0) return null
  return {
    latitude: Math.round(lat * 10) / 10,
    longitude: Math.round(lon * 10) / 10,
    city: decode(get("x-vercel-ip-city")),
    region: decode(get("x-vercel-ip-country-region")),
    country: decode(get("x-vercel-ip-country")),
  }
}
