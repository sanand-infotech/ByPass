import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { changeTicketStatus, getTicket, parseTicketKind } from "@/lib/platform/tickets"

type Ctx = { params: Promise<{ kind: string; id: string }> }

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const p = await params
    const kind = parseTicketKind(p.kind)
    const id = idParam(p.id)
    if (!kind || !id) return apiError("Invalid ticket.", 400)
    const ticket = await getTicket(ctx.admin, kind, id)
    return ticket ? apiOk(ticket) : apiError("Ticket not found.", 404)
  })
}

/** { action: "close" | "reopen", note? } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const p = await params
    const kind = parseTicketKind(p.kind)
    const id = idParam(p.id)
    if (!kind || !id) return apiError("Invalid ticket.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await changeTicketStatus(ctx.admin, kind, id, json.body, actorOf(ctx)))
  })
}
