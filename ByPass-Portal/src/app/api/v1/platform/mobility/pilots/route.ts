import type { NextRequest } from "next/server"

import { platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { listPilots } from "@/lib/platform/mobility"
import { parseVerification } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** ?verification=submitted (default, oldest first) | approved | rejected | draft | all */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) =>
    apiOk({ items: await listPilots(ctx.admin, parseVerification(req.nextUrl.searchParams.get("verification"))) })
  )
}
