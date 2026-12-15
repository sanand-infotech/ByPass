import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { hasMapServiceCredentials, olaAutocomplete } from "@/lib/ola-maps/client"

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
  const input = sp.get("input")?.trim()
  if (!input) {
    return apiError("Missing input query parameter.", 400, "invalid_request")
  }

  const latRaw = sp.get("lat")
  const lonRaw = sp.get("lon") ?? sp.get("lng")
  const radiusRaw = sp.get("radius")
  const lat = latRaw !== null && latRaw.trim() !== "" ? Number(latRaw) : NaN
  const lon = lonRaw !== null && lonRaw.trim() !== "" ? Number(lonRaw) : NaN
  const radius = radiusRaw !== null && radiusRaw.trim() !== "" ? Number(radiusRaw) : NaN

  try {
    const predictions = await olaAutocomplete(input, {
      location: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : undefined,
      radius: Number.isFinite(radius) && radius > 0 ? radius : undefined,
    })
    return apiOk({ predictions })
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Map service autocomplete failed.",
      502,
      "ola_maps_error"
    )
  }
}
