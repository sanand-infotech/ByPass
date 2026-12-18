import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

type OfferRow = {
  request_id: number
  kind: string
  vehicle_type: string
  pickup_name: string
  pickup_lat: number
  pickup_lng: number
  drop_name: string
  distance_m: number
  est_km: number
  est_min: number
  fare_paise: number
  payment_method: string
  expires_at: string
}

/**
 * The pilot's pending offers. The push and the live channel announce them; this is what the app shows, and the
 * backup when a push is missed. Only what's needed to decide: no passenger name until accepted.
 */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const { data, error } = await ctx.db.rpc("my_offers")
    if (error) return mobilityDbError(error)
    return apiOk({
      offers: ((data ?? []) as OfferRow[]).map((o) => ({
        requestId: o.request_id,
        kind: o.kind,
        vehicleType: o.vehicle_type,
        pickup: { name: o.pickup_name, lat: o.pickup_lat, lng: o.pickup_lng },
        dropName: o.drop_name,
        distanceM: o.distance_m,
        estKm: Number(o.est_km),
        estMin: o.est_min,
        farePaise: o.fare_paise,
        paymentMethod: o.payment_method,
        expiresAt: o.expires_at,
      })),
    })
  })
}
