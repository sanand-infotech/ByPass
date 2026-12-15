import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { hasMapServiceCredentials, olaDistanceMatrix } from "@/lib/ola-maps/client"

const pointSchema = z.object({
  lat: z.number(),
  lon: z.number(),
})

const matrixBodySchema = z.object({
  origins: z.array(pointSchema).min(1).max(25),
  destinations: z.array(pointSchema).min(1).max(25),
  basic: z.boolean().optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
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

  const parsed = matrixBodySchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  try {
    const matrix = await olaDistanceMatrix(parsed.data.origins, parsed.data.destinations, {
      basic: parsed.data.basic,
    })
    return apiOk({ matrix })
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Map service distance matrix failed.",
      502,
      "ola_maps_error"
    )
  }
}
