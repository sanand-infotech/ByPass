import type { NextRequest } from "next/server"

import { platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { adminPaymentFilters } from "@/lib/mobility/payments"
import { firstIssue } from "@/lib/mobility/rules"
import { listPayments } from "@/lib/platform/mobility"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** All payments, newest first: `?status=`, `?q=` (receipt number, name or mobile), `?before=` for the next page. */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) => {
    const parsed = adminPaymentFilters.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return apiOk(await listPayments(ctx.admin, parsed.data))
  })
}
