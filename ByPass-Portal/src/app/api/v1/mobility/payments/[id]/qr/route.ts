import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { SAMPLE_UPI_ID, upiUri } from "@/lib/mobility/payments"
import { getPayment } from "@/lib/mobility/payments-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * What the pilot's Collect screen shows as a UPI QR. For now always a SAMPLE (`sample: true`): pilots don't have a
 * UPI ID on file yet and the address can't receive money. The pilot still confirms the payment by hand.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    const p = id ? await getPayment(ctx, id) : null
    if (!p || p.role !== "pilot") return apiError("Payment not found.", 404, "not_found")
    if (p.status !== "due") return apiError("This payment is already recorded.", 409, "invalid_state")
    const payeeName = p.pilotName ?? "ByPass pilot"
    return apiOk({
      sample: true,
      upiId: SAMPLE_UPI_ID,
      payeeName,
      amountPaise: p.amountPaise,
      uri: upiUri({ payeeVpa: SAMPLE_UPI_ID, payeeName, amountPaise: p.amountPaise, note: `ByPass ${p.receiptNo}` }),
    })
  })
}
