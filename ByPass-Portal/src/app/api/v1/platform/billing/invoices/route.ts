import type { NextRequest } from "next/server"

import { actorOf, fromResult, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { generateInvoices, listInvoices, parseInvoiceFilters } from "@/lib/platform/billing"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** ?status=issued|paid|void&orgId=&month=YYYY-MM */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) => apiOk(await listInvoices(ctx.admin, parseInvoiceFilters(req.nextUrl.searchParams))))
}

/** { month: "YYYY-MM", orgIds? }: issues that month's invoices. */
export async function POST(req: NextRequest) {
  return platformRoute(req, async (ctx) => {
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await generateInvoices(ctx.admin, json.body, actorOf(ctx)), 201)
  })
}
