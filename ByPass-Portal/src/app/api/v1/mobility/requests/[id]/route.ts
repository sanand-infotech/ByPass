import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRequest } from "@/lib/mobility/quick-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** One request, for its requester or its pilot (RLS). Includes the pilot's position for the requester while on. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    const request = id ? await loadRequest(ctx, id) : null
    if (!request) return apiError("Trip not found.", 404, "not_found")
    return apiOk(request)
  })
}
