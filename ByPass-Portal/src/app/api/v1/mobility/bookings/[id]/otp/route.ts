import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** A new pickup code for the passenger's confirmed booking (lost phone, locked code). At most 3 times. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Booking not found.", 404, "not_found")
    const { data, error } = await ctx.db.rpc("new_code", { p_booking_id: id })
    if (error) return mobilityDbError(error)
    return apiOk({ otp: data as string })
  })
}
