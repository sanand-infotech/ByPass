import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { requestSchema } from "@/lib/mobility/quick"
import { dispatchNow, loadRequest } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Asks for a quick ride at the quoted fare. The nearest pilots are offered it straight away; after that the
 * 5-second dispatch job widens the search until a pilot accepts or the search time runs out. The 4-digit pickup
 * code is returned only here (it's stored hashed): the app keeps it, POST /requests/{id}/otp issues a new one.
 */
export async function POST(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const body = await readBody(req, requestSchema)
    if ("response" in body) return body.response

    const { data, error } = await ctx.db.rpc("create_request", {
      p_quote_id: body.data.quoteId,
      p_vehicle_type: body.data.vehicleType,
      p_payment_method: body.data.paymentMethod,
      p_parcel: null,
    })
    if (error) {
      // ride_requests_one_open_per_requester
      if (error.code === "23505") return apiError("You already have a trip in progress.", 409, "request_open")
      return mobilityDbError(error)
    }
    const { request_id: id, pickup_otp: pickupOtp } = data as { request_id: number; pickup_otp: string }
    const offered = await dispatchNow(id)
    return apiOk({ request: await loadRequest(ctx, id), pickupOtp, offered }, 201)
  })
}
