import { after, type NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { notifyRide } from "@/lib/mobility/ride-notify"
import { bookSchema } from "@/lib/mobility/rides"
import { loadRide } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Books seats. The 4-digit pickup code is returned only here (it's stored hashed), so the app must keep it;
 * POST /bookings/{id}/otp issues a new one.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Ride not found.", 404, "not_found")
    const body = await readBody(req, bookSchema)
    if ("response" in body) return body.response

    const { data, error } = await ctx.db.rpc("book_seats", {
      p_ride_id: id,
      p_seats: body.data.seats,
      p_payment_method: body.data.paymentMethod,
    })
    if (error) return mobilityDbError(error)
    const { booking_id: bookingId, otp } = data as { booking_id: number; otp: string }

    after(() => notifyRide({ kind: "booked", bookingId }))
    return apiOk({ bookingId, otp, ride: await loadRide(ctx, id) }, 201)
  })
}
