import { after, type NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { notifyRide } from "@/lib/mobility/ride-notify"
import { optionalReasonSchema } from "@/lib/mobility/rides"
import { loadRide, rideOfBooking } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Cancels a confirmed booking. The passenger can until departure (no reason needed); the ride's pilot must
 * give a reason. The other side is emailed.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Booking not found.", 404, "not_found")
    const body = await readBody(req, optionalReasonSchema)
    if ("response" in body) return body.response
    const reason = body.data.reason || null

    const rideId = await rideOfBooking(ctx, id)
    if (!rideId) return apiError("Booking not found.", 404, "not_found")
    const before = await loadRide(ctx, rideId)
    const by = before?.isMine ? "pilot" : "passenger"
    const current = before?.myBooking?.id === id ? before.myBooking : before?.bookings?.find((b) => b.id === id)
    if (current && current.status !== "confirmed") {
      const word = { cancelled: "already cancelled", picked_up: "already on board", completed: "already completed", no_show: "marked as a no-show" }[current.status] ?? current.status
      return apiError(`This booking is ${word}.`, 409, "invalid_state")
    }

    const { error } = await ctx.db.rpc("cancel_booking", { p_booking_id: id, p_reason: reason })
    if (error) {
      if (error.message === "invalid_state" && by === "passenger") {
        return apiError("This booking can't be cancelled now. The ride has already left or ended.", 409, "invalid_state")
      }
      return mobilityDbError(error)
    }

    after(() => notifyRide({ kind: "booking_cancelled", bookingId: id, by, reason }))
    return apiOk(await loadRide(ctx, rideId))
  })
}
