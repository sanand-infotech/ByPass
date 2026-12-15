import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { hasMapServiceCredentials, olaGeocode } from "@/lib/ola-maps/client"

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

  const address = req.nextUrl.searchParams.get("address")?.trim()
  if (!address || address.length < 2) {
    return apiError("Missing or too-short address query parameter.", 400, "invalid_request")
  }

  const language = req.nextUrl.searchParams.get("language") || undefined
  try {
    const results = await olaGeocode(address, { language })
    return apiOk({ results })
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Map service geocoding failed.",
      502,
      "ola_maps_error"
    )
  }
}
