import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { requestSchema } from "@/lib/mobility/quick"
import { dispatchNow, loadRequest, trackingUrl } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Asks for a quick ride or a parcel delivery at the quoted fare. The nearest pilots are offered it straight away;
 * after that the 5-second dispatch job widens the search until a pilot accepts or the search time runs out.
 * The 4-digit codes are returned only here (they're stored hashed): the app keeps them, POST /requests/{id}/otp
 * issues new ones. Parcels also get the receiver's delivery code and a tracking link for the sender to share; the
 * code rides in the link's #fragment, which browsers never send to the server.
 */
export async function POST(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const body = await readBody(req, requestSchema)
    if ("response" in body) return body.response

    const { data: quote, error: quoteError } = await ctx.db.from("fare_quotes").select("service, parcel").eq("id", body.data.quoteId).maybeSingle()
    if (quoteError) throw quoteError
    if (!quote) return apiError("Check the price again.", 404, "not_found")
    const spec = quote.parcel as { size: string; weight_kg: number } | null
    const receiver = body.data.parcel
    if (quote.service === "parcel" && (!spec || !receiver)) return apiError("Add the receiver's details.", 422, "parcel_required")

    const { data, error } = await ctx.db.rpc("create_request", {
      p_quote_id: body.data.quoteId,
      p_vehicle_type: body.data.vehicleType,
      p_payment_method: body.data.paymentMethod,
      p_parcel:
        quote.service === "parcel" && spec && receiver
          ? {
              receiver_name: receiver.receiverName,
              receiver_phone: receiver.receiverPhone,
              receiver_email: receiver.receiverEmail ?? "",
              size: spec.size,
              weight_kg: spec.weight_kg,
              contents: receiver.contents,
              notes: receiver.notes ?? "",
            }
          : null,
    })
    if (error) {
      // ride_requests_one_open_per_requester
      if (error.code === "23505") return apiError("You already have a trip in progress.", 409, "request_open")
      return mobilityDbError(error)
    }
    const result = data as { request_id: number; pickup_otp: string; drop_otp?: string; tracking_token?: string }
    const id = result.request_id
    const offered = await dispatchNow(id)
    const parcelCodes = result.tracking_token
      ? { dropOtp: result.drop_otp ?? null, trackUrl: trackingUrl(req, result.tracking_token, result.drop_otp) }
      : {}
    return apiOk({ request: await loadRequest(ctx, id), pickupOtp: result.pickup_otp, offered, ...parcelCodes }, 201)
  })
}
