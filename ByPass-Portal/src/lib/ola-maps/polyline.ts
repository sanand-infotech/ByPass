import type { LatLon } from "./types"

/**
 * Decodes an encoded polyline string (Google/Ola precision-5 format)
 * into an ordered list of `{ lat, lon }` coordinates.
 */
export function decodePolyline(encoded: string, precision = 5): LatLon[] {
  if (!encoded) return []
  const factor = Math.pow(10, precision)
  const points: LatLon[] = []
  let index = 0
  let lat = 0
  let lng = 0

  while (index < encoded.length) {
    let result = 0
    let shift = 0
    let byte: number

    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20 && index < encoded.length)

    const dLat = result & 1 ? ~(result >> 1) : result >> 1
    lat += dLat

    if (index >= encoded.length) break

    result = 0
    shift = 0
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20 && index < encoded.length)

    const dLng = result & 1 ? ~(result >> 1) : result >> 1
    lng += dLng

    points.push({
      lat: lat / factor,
      lon: lng / factor,
    })
  }

  return points
}

/**
 * Encodes `{ lat, lon }[]` into a precision-5 polyline string.
 */
export function encodePolyline(points: LatLon[], precision = 5): string {
  const factor = Math.pow(10, precision)
  let output = ""
  let prevLat = 0
  let prevLng = 0

  const encodeValue = (v: number) => {
    let val = v < 0 ? ~(v << 1) : v << 1
    while (val >= 0x20) {
      output += String.fromCharCode((0x20 | (val & 0x1f)) + 63)
      val >>= 5
    }
    output += String.fromCharCode(val + 63)
  }

  for (const pt of points) {
    const lat = Math.round(pt.lat * factor)
    const lng = Math.round(pt.lon * factor)
    encodeValue(lat - prevLat)
    encodeValue(lng - prevLng)
    prevLat = lat
    prevLng = lng
  }

  return output
}

export function haversineKm(a: LatLon, b: LatLon): number {
  const R = 6371
  const rad = (deg: number) => (deg * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function isValidCoordinate(pt: LatLon | null | undefined): pt is LatLon {
  if (!pt) return false
  if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return false
  if (pt.lat === 0 && pt.lon === 0) return false
  return Math.abs(pt.lat) <= 90 && Math.abs(pt.lon) <= 180
}
