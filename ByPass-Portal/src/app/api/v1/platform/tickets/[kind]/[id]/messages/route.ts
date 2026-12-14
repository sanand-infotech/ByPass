import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { parseTicketKind, replyToTicket } from "@/lib/platform/tickets"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** { body }: answers as the office (driver tickets) or as ByPass support (organisation tickets). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const p = await params
    const kind = parseTicketKind(p.kind)
    const id = idParam(p.id)
    if (!kind || !id) return apiError("Invalid ticket.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await replyToTicket(ctx.admin, kind, id, json.body, actorOf(ctx)), 201)
  })
}
