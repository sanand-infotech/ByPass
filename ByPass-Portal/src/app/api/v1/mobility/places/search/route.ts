import type { NextRequest } from "next/server"

import { checkCallerLimit, callerLimiter } from "@/lib/mobility/limits"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { hasMapServiceCredentials, olaAutocomplete, olaGeocode } from "@/lib/ola-maps/client"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export type PlaceResult = { name: string; address: string; lat: number; lng: number }

/**
 * Place search for pilots and passengers: ?q=…&lat&lng (bias near the user). The /maps routes need an org user,
 * so the mobility apps use this one. Only results with coordinates are returned.
 */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const wait = checkCallerLimit(callerLimiter, "places", ctx.authUserId)
    if (wait) return apiError("Too many requests. Try again in a minute.", 429, "rate_limited", { retryAfter: wait })
    const sp = req.nextUrl.searchParams
    const q = (sp.get("q") ?? "").trim()
    if (q.length < 2) return apiOk({ places: [] as PlaceResult[] })
    if (q.length > 200) return apiError("Search for a shorter name.", 422, "invalid_input")
    if (!hasMapServiceCredentials()) return apiError("Place search isn't available right now.", 503, "maps_unavailable")

    const lat = Number(sp.get("lat"))
    const lng = Number(sp.get("lng"))
    const near = sp.get("lat") && sp.get("lng") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lon: lng } : undefined
    try {
      const predictions = await olaAutocomplete(q, { location: near })
      let places: PlaceResult[] = predictions
        .filter((p) => p.lat !== null && p.lon !== null)
        .map((p) => ({ name: p.mainText || p.description, address: p.secondaryText || p.description, lat: p.lat!, lng: p.lon! }))
      if (!places.length) {
        const found = await olaGeocode(q)
        places = found.map((g) => ({ name: g.name || g.formattedAddress.split(",")[0], address: g.formattedAddress, lat: g.lat, lng: g.lon }))
      }
      return apiOk({ places: places.slice(0, 8) })
    } catch (e) {
      console.error("[places] search failed", e instanceof Error ? e.message : e)
      return apiError("Place search failed. Try again.", 502, "maps_error")
    }
  })
}
