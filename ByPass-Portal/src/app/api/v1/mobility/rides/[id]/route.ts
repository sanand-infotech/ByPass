import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRide } from "@/lib/mobility/rides-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** One ride, as far as the caller may see it (RLS): an open ride, or one they're the pilot or a passenger of. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Ride not found.", 404, "not_found")
    const ride = await loadRide(ctx, id)
    if (!ride) return apiError("Ride not found.", 404, "not_found")
    return apiOk(ride)
  })
}
