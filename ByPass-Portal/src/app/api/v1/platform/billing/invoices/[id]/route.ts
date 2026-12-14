import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { getInvoice, setInvoiceStatus } from "@/lib/platform/billing"

type Ctx = { params: Promise<{ id: string }> }

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Invalid invoice id.", 400)
    const invoice = await getInvoice(ctx.admin, id)
    return invoice ? apiOk(invoice) : apiError("Invoice not found.", 404)
  })
}

/** { status: "paid" | "issued" | "void", reference?, note? } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Invalid invoice id.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await setInvoiceStatus(ctx.admin, id, json.body, actorOf(ctx)))
  })
}
