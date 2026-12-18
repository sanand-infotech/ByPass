import type { NextRequest } from "next/server"

import { platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { getAccount } from "@/lib/platform/mobility"
import { uuidParam } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = uuidParam((await params).id)
    if (!id) return apiError("Invalid account.", 400)
    const account = await getAccount(ctx.admin, id)
    return account ? apiOk(account) : apiError("Account not found.", 404, "not_found")
  })
}
