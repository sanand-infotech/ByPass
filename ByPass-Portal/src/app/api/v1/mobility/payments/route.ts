import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { historySchema } from "@/lib/mobility/payments"
import { listPayments } from "@/lib/mobility/payments-server"
import { firstIssue } from "@/lib/mobility/rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Payment history: `?as=payer` (what I paid, the default) or `?as=pilot` (what I collected); `?before=` pages. */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const parsed = historySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return apiOk(await listPayments(ctx, parsed.data.as, parsed.data.before, parsed.data.limit))
  })
}
