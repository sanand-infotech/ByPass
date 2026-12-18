import "server-only"

import { hasMapServiceCredentials, olaDirections } from "@/lib/ola-maps/client"
import { distanceMeters } from "@/lib/mobility/rides"

export type RouteInfo = { km: number; minutes: number; polyline: string | null }

/**
 * Driving distance and time between two points, from Ola Maps (or Stadia, see mapProvider()).
 *
 * LOCAL TESTING ONLY: with no map keys, MOBILITY_LOCAL_ROUTES=straight-line gives a rough estimate (straight line
 * × 1.3 at 40 km/h) so the flow can be tried on a laptop. It is refused in production builds, so a missing key
 * there is an error, never a made-up route.
 */
export async function routeBetween(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<RouteInfo | null> {
  if (hasMapServiceCredentials()) {
    const r = await olaDirections({ lat: from.lat, lon: from.lng }, { lat: to.lat, lon: to.lng }, { trafficMetadata: true })
    if (!r || r.distanceMeters <= 0) return null
    return {
      km: Math.round(r.distanceMeters / 10) / 100,
      minutes: Math.max(1, Math.round(r.durationSeconds / 60)),
      polyline: r.encodedPolyline || null,
    }
  }
  if (process.env.NODE_ENV !== "production" && process.env.MOBILITY_LOCAL_ROUTES === "straight-line") {
    const km = Math.round((distanceMeters(from, to) * 1.3) / 10) / 100
    return { km, minutes: Math.max(1, Math.round((km / 40) * 60)), polyline: null }
  }
  throw new Error("maps_unconfigured")
}
