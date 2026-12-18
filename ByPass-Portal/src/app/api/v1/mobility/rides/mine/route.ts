import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { myRides } from "@/lib/mobility/rides-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The pilot's rides with every booking: open and started first, then the last 30 days. */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => apiOk({ rides: await myRides(ctx) }))
}
