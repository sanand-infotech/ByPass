import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { hasMapServiceCredentials, olaDirections } from "@/lib/ola-maps/client"

const pointSchema = z.object({
  lat: z.number(),
  lon: z.number(),
})

const directionsBodySchema = z.object({
  origin: pointSchema,
  destination: pointSchema,
  waypoints: z.array(pointSchema).optional(),
  mode: z.enum(["driving", "walking", "two-wheeler"]).optional(),
  alternatives: z.boolean().optional(),
})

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
  const oLatRaw = sp.get("originLat")
  const oLonRaw = sp.get("originLon") ?? sp.get("originLng")
  const dLatRaw = sp.get("destLat")
  const dLonRaw = sp.get("destLon") ?? sp.get("destLng")

  const originLat = oLatRaw !== null && oLatRaw.trim() !== "" ? Number(oLatRaw) : NaN
  const originLon = oLonRaw !== null && oLonRaw.trim() !== "" ? Number(oLonRaw) : NaN
  const destLat = dLatRaw !== null && dLatRaw.trim() !== "" ? Number(dLatRaw) : NaN
  const destLon = dLonRaw !== null && dLonRaw.trim() !== "" ? Number(dLonRaw) : NaN

  if (
    !Number.isFinite(originLat) ||
    !Number.isFinite(originLon) ||
    !Number.isFinite(destLat) ||
    !Number.isFinite(destLon)
  ) {
    return apiError(
      "Valid originLat, originLon, destLat, destLon query params are required.",
      400,
      "invalid_request"
    )
  }

  try {
    const route = await olaDirections(
      { lat: originLat, lon: originLon },
      { lat: destLat, lon: destLon }
    )
    return apiOk({ route })
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Map service directions failed.",
      502,
      "ola_maps_error"
    )
  }
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true })
  if ("response" in auth) return auth.response

  if (!hasMapServiceCredentials()) {
    return apiError(
      "Map service credentials are not configured.",
      503,
      "ola_maps_unconfigured"
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = directionsBodySchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  const v = parsed.data
  try {
    const route = await olaDirections(v.origin, v.destination, {
      waypoints: v.waypoints,
      mode: v.mode,
      alternatives: v.alternatives,
    })
    return apiOk({ route })
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Map service directions failed.",
      502,
      "ola_maps_error"
    )
  }
}
