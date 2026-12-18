import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { getPayment } from "@/lib/mobility/payments-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** A receipt: amount, how and when it was paid, the trip, the pilot and the vehicle. Payer or pilot only. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    const p = id ? await getPayment(ctx, id) : null
    return p ? apiOk(p) : apiError("Payment not found.", 404, "not_found")
  })
}
