import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { activeRequest } from "@/lib/mobility/quick-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The caller's trip in progress (as passenger or as pilot), or null. The apps call this when they open. */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => apiOk({ request: await activeRequest(ctx) }))
}
