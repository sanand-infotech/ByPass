import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { changeOrganizationStatus } from "@/lib/platform/org-admin"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** { action: "disable" | "enable" | "delete" | "restore", reason? } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await changeOrganizationStatus(ctx.admin, orgId, json.body, actorOf(ctx)))
  })
}
