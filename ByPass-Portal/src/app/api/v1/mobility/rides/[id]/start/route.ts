import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRide } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The pilot starts the ride (from 30 minutes before departure, with at least one booking). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Ride not found.", 404, "not_found")
    const { error } = await ctx.db.rpc("start_ride", { p_ride_id: id })
    if (error) {
      // start_ride says why in the detail: too early, nobody booked, or another trip still running.
      if (error.message === "invalid_state" && error.details) return apiError(error.details, 409, "invalid_state")
      if (error.message === "invalid_state") return apiError("You can start the ride from 30 minutes before departure.", 409, "invalid_state")
      return mobilityDbError(error)
    }
    return apiOk(await loadRide(ctx, id))
  })
}
