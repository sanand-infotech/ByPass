import type { NextRequest } from "next/server"

import { platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { getPilot } from "@/lib/platform/mobility"
import { uuidParam } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The application: account, licence, vehicle, documents (with 10-minute signed links) and history. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = uuidParam((await params).id)
    if (!id) return apiError("Invalid pilot.", 400)
    const pilot = await getPilot(ctx.admin, id)
    return pilot ? apiOk(pilot) : apiError("Pilot not found.", 404, "not_found")
  })
}
