import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { pickupSchema } from "@/lib/mobility/rides"
import { loadRide, rideOfBooking } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The pilot enters the passenger's 4-digit code. A wrong code is 422 with `attemptsLeft`; after too many wrong
 * tries the code is locked (423) and the passenger has to get a new one in their app.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Booking not found.", 404, "not_found")
    const body = await readBody(req, pickupSchema)
    if ("response" in body) return body.response

    const { data, error } = await ctx.db.rpc("pickup_booking", { p_booking_id: id, p_code: body.data.otp })
    if (error) {
      if (error.message === "not_found") return apiError("Start the ride first, then enter the code.", 404, "not_found")
      return mobilityDbError(error)
    }
    const result = data as { ok: boolean; error?: string; attempts_left?: number }
    if (!result.ok) {
      if (result.error === "otp_incorrect") {
        const left = result.attempts_left ?? 0
        return apiError(`That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`, 422, "otp_incorrect", { attemptsLeft: left })
      }
      if (result.error === "otp_locked") return apiError("Too many wrong codes. Ask the passenger to get a new code in their app.", 423, "otp_locked")
      return apiError("The passenger needs a new code. Ask them to get one in their app.", 409, result.error ?? "otp_missing")
    }
    const rideId = await rideOfBooking(ctx, id)
    return apiOk(rideId ? await loadRide(ctx, rideId) : null)
  })
}
