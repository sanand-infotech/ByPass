import type { NextRequest } from "next/server"

import { platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { listAccounts } from "@/lib/platform/mobility"
import { parseAccountFilters } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Pilots and passengers. ?role=pilot|passenger&status=active|suspended&q=name, email or mobile (newest 200). */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) => apiOk({ items: await listAccounts(ctx.admin, parseAccountFilters(req.nextUrl.searchParams)) }))
}
