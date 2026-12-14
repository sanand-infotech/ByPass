import type { NextRequest } from "next/server"

import { authenticatePlatformRequest } from "@/lib/api/platform-auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { listTrips, parseTripFilters } from "@/lib/platform/data"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Trips in every organisation. Query: from, to (yyyy-mm-dd, India dates), orgId, status, limit, offset. */
export async function GET(req: NextRequest) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  const filters = parseTripFilters(req.nextUrl.searchParams)
  try {
    const { items, total } = await listTrips(auth.ctx.admin, filters)
    return apiOk({ items, total, ...filters })
  } catch (e) {
    return apiError(e instanceof Error ? e.message : "Could not load trips.", 500)
  }
}
