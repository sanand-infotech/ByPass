import type { NextRequest } from "next/server"

import { actorOf, fromResult, platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { reviewPilot } from "@/lib/platform/mobility"
import { uuidParam } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Approves a submitted application: the pilot, their vehicle and pending documents become approved. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = uuidParam((await params).id)
    if (!id) return apiError("Invalid pilot.", 400)
    return fromResult(await reviewPilot(ctx.admin, actorOf(ctx), id, { approve: true }))
  })
}
