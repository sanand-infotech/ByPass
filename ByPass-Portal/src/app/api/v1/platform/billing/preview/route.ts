import type { NextRequest } from "next/server"

import { fromResult, platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight } from "@/lib/api/response"
import { previewMonth } from "@/lib/platform/billing"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** ?month=YYYY-MM: completed trips and the amount for each organisation, and any invoice already made. */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) => fromResult(await previewMonth(ctx.admin, req.nextUrl.searchParams.get("month") ?? "")))
}
