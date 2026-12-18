import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { publishSchema } from "@/lib/mobility/rides"
import { loadRide } from "@/lib/mobility/rides-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Publishes a shared ride from a quote. publish_ride checks the quote, seats, time and price cap itself. */
export async function POST(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const body = await readBody(req, publishSchema())
    if ("response" in body) return body.response
    const b = body.data

    const { data: id, error } = await ctx.db.rpc("publish_ride", {
      p_quote_id: b.quoteId,
      p_depart_at: b.departAt,
      p_seats: b.seats,
      p_price_per_seat_paise: b.pricePerSeatPaise,
      p_notes: b.notes ?? null,
    })
    if (error) return mobilityDbError(error)
    return apiOk(await loadRide(ctx, Number(id)), 201)
  })
}
