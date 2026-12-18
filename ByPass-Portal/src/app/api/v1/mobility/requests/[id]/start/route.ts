import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { isTripPhotoPath, startSchema } from "@/lib/mobility/quick"
import { loadRequest } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The pilot enters the passenger's 4-digit pickup code: the trip starts and any waiting charge is added. A wrong
 * code is 422 with attemptsLeft; too many wrong codes lock it (423) until the passenger gets a new one.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const body = await readBody(req, startSchema)
    if ("response" in body) return body.response
    if (body.data.photoPath && !isTripPhotoPath(id, body.data.photoPath)) return apiError("Take the pickup photo again.", 422, "invalid_path")
    const { data, error } = await ctx.db.rpc("start_request", { p_request_id: id, p_code: body.data.otp, p_photo_path: body.data.photoPath ?? null })
    if (error) return mobilityDbError(error)
    const result = data as { ok: boolean; error?: string; attempts_left?: number }
    if (!result.ok) {
      if (result.error === "otp_incorrect") {
        const left = result.attempts_left ?? 0
        return apiError(`That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`, 422, "otp_incorrect", { attemptsLeft: left })
      }
      if (result.error === "otp_locked") return apiError("Too many wrong codes. Ask the passenger to get a new code in their app.", 423, "otp_locked")
      return apiError("The passenger needs a new code. Ask them to get one in their app.", 409, result.error ?? "otp_missing")
    }
    return apiOk(await loadRequest(ctx, id))
  })
}
