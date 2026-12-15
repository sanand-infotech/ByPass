import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { hasMapServiceCredentials, olaReverseGeocode } from "@/lib/ola-maps/client"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true })
  if ("response" in auth) return auth.response

  if (!hasMapServiceCredentials()) {
    return apiError(
      "Map service credentials are not configured.",
      503,
      "ola_maps_unconfigured"
    )
  }

  const sp = req.nextUrl.searchParams
  const latRaw = sp.get("lat")
  const lonRaw = sp.get("lon") ?? sp.get("lng")
  const lat = latRaw !== null && latRaw.trim() !== "" ? Number(latRaw) : NaN
  const lon = lonRaw !== null && lonRaw.trim() !== "" ? Number(lonRaw) : NaN
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return apiError(
      "Valid numeric lat and lon (or lng) parameters are required.",
      400,
      "invalid_request"
    )
  }

  const language = sp.get("language") || undefined
  try {
    const results = await olaReverseGeocode(lat, lon, { language })
    return apiOk({ results })
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Map service reverse geocoding failed.",
      502,
      "ola_maps_error"
    )
  }
}
