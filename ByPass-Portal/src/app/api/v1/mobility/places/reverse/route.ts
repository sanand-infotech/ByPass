import type { NextRequest } from "next/server"

import { checkCallerLimit, callerLimiter } from "@/lib/mobility/limits"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { hasMapServiceCredentials, olaReverseGeocode } from "@/lib/ola-maps/client"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The address at a point (for "use my location" or a dropped pin): ?lat&lng */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const wait = checkCallerLimit(callerLimiter, "places", ctx.authUserId)
    if (wait) return apiError("Too many requests. Try again in a minute.", 429, "rate_limited", { retryAfter: wait })
    const sp = req.nextUrl.searchParams
    const lat = Number(sp.get("lat"))
    const lng = Number(sp.get("lng"))
    if (!sp.get("lat") || !sp.get("lng") || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return apiError("That location isn't valid.", 422, "invalid_point")
    }
    if (!hasMapServiceCredentials()) return apiError("Addresses aren't available right now.", 503, "maps_unavailable")
    try {
      const [first] = await olaReverseGeocode(lat, lng)
      if (!first) return apiOk({ place: null })
      return apiOk({ place: { name: first.name || first.formattedAddress.split(",")[0], address: first.formattedAddress, lat, lng } })
    } catch (e) {
      console.error("[places] reverse failed", e instanceof Error ? e.message : e)
      return apiError("Couldn't look up this address. Try again.", 502, "maps_error")
    }
  })
}
