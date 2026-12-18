import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRide, rideOfBooking } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The pilot drops a picked-up passenger. A payment record is created (cash or UPI, collected by the pilot) and the ride completes once nobody is left. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Booking not found.", 404, "not_found")
    const { error } = await ctx.db.rpc("drop_booking", { p_booking_id: id })
    if (error) return mobilityDbError(error)
    const rideId = await rideOfBooking(ctx, id)
    return apiOk(rideId ? await loadRide(ctx, rideId) : null)
  })
}
