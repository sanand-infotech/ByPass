import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { parseSearch } from "@/lib/mobility/rides"
import { searchRides } from "@/lib/mobility/rides-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Open rides on a date that start and end within 5 km of the passenger's points: ?fromLat&fromLng&toLat&toLng&date&seats */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const q = parseSearch(req.nextUrl.searchParams)
    if ("error" in q) return apiError(q.error, 422, "invalid_input")
    return apiOk({ rides: await searchRides(ctx, q) })
  })
}
