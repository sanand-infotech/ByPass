import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { completeSchema, isTripPhotoPath } from "@/lib/mobility/quick"
import { loadRequest } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The pilot ends the trip at the drop. Parcels need the receiver's 4-digit code and the delivery photo (after
 * /arrived-drop). The payment (fare + waiting) is recorded as due, collected in cash or by UPI.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const body = await readBody(req, completeSchema)
    if ("response" in body) return body.response
    if (body.data.photoPath && !isTripPhotoPath(id, body.data.photoPath)) return apiError("Take the delivery photo again.", 422, "invalid_path")
    const { data, error } = await ctx.db.rpc("complete_request", { p_request_id: id, p_code: body.data.otp ?? null, p_photo_path: body.data.photoPath ?? null })
    if (error) {
      if (error.message === "photo_required") return apiError("Take a photo of the delivered parcel first.", 422, "photo_required")
      return mobilityDbError(error)
    }
    const result = data as { ok: boolean; payment_id?: number; error?: string; attempts_left?: number }
    if (!result.ok) {
      if (result.error === "otp_incorrect") {
        const left = result.attempts_left ?? 0
        return apiError(`That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`, 422, "otp_incorrect", { attemptsLeft: left })
      }
      if (result.error === "otp_locked") return apiError("Too many wrong codes. Ask the sender to get a new delivery code in their app.", 423, "otp_locked")
      if (result.error) return apiError("The receiver needs a new code. Ask the sender to get one in their app.", 409, result.error)
      return apiError("This trip can't be completed yet.", 409, "invalid_state")
    }
    return apiOk({ request: await loadRequest(ctx, id), paymentId: result.payment_id ?? null })
  })
}
