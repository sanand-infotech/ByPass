import type { NextRequest } from "next/server"

import { platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { listTickets, parseTicketFilters } from "@/lib/platform/tickets"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** ?kind=driver|org&status=open|answered|replied|closed|waiting&orgId= */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) => apiOk({ items: await listTickets(ctx.admin, parseTicketFilters(req.nextUrl.searchParams)) }))
}
