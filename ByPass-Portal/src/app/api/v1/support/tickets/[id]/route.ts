import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const patchTicketSchema = z.object({
  status: z.enum(["open", "answered", "replied", "closed"]),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const ticketId = Number(id)
  if (!ticketId) return apiError("Invalid ticket id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = patchTicketSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId !== null
  if (
    isDriverSelf &&
    !ctx.canDispatch &&
    parsed.data.status !== "replied" &&
    parsed.data.status !== "closed"
  ) {
    return apiError(
      "Forbidden: drivers may only set status to replied or closed.",
      403,
      "forbidden"
    )
  }

  let query = ctx.supabase
    .from("support_tickets")
    .update({ status: parsed.data.status })
    .eq("id", ticketId)
    .eq("org_id", ctx.orgId)

  if (isDriverSelf && !ctx.canDispatch) {
    query = query.eq("driver_id", ctx.driverId!)
  }

  const { data, error } = await query
    .select("id, status, last_message_at, closed_by, closed_at")
    .maybeSingle()

  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Support tickets are not enabled yet.", 501, "not_enabled")
    }
    return apiDbError(error, 400)
  }
  if (!data) return apiError("Support ticket not found.", 404, "not_found")
  return apiOk(data)
}
