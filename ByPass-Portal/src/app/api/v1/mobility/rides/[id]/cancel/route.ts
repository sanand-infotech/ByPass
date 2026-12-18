import { after, type NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { notifyRide } from "@/lib/mobility/ride-notify"
import { reasonSchema } from "@/lib/mobility/rides"
import { loadRide } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The pilot cancels an open ride with a reason; every confirmed booking is cancelled and the passengers are told. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Ride not found.", 404, "not_found")
    const body = await readBody(req, reasonSchema)
    if ("response" in body) return body.response

    // Who to tell, read before the bookings are cancelled.
    const before = await loadRide(ctx, id)
    const passengerIds = (before?.bookings ?? []).filter((b) => b.status === "confirmed" && b.passenger).map((b) => b.passenger!.id)

    const { error } = await ctx.db.rpc("cancel_ride", { p_ride_id: id, p_reason: body.data.reason })
    if (error) return mobilityDbError(error)

    after(() => notifyRide({ kind: "ride_cancelled", rideId: id, passengerIds, reason: body.data.reason }))
    return apiOk(await loadRide(ctx, id))
  })
}
