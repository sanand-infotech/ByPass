import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { myBookings } from "@/lib/mobility/rides-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The passenger's booked rides (each with `myBooking`): active ones first, soonest first. */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => apiOk({ rides: await myBookings(ctx) }))
}
