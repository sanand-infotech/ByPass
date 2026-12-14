import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const MESSAGE_COLUMNS = "id, ticket_id, created_at, author, body"

const postMessageSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  author: z.enum(["driver", "office"]).optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

async function verifyTicketAccess(
  req: NextRequest,
  ticketIdParam: string
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return { response: auth.response }
  const { ctx } = auth

  const ticketId = Number(ticketIdParam)
  if (!ticketId) {
    return { response: apiError("Invalid ticket id.", 400, "invalid_request") }
  }

  const { data: ticket, error } = await ctx.supabase
    .from("support_tickets")
    .select("id, driver_id, status")
    .eq("id", ticketId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (error) {
    if (isMissingTableError(error)) {
      return {
        response: apiError("Support tickets are not enabled yet.", 501, "not_enabled"),
      }
    }
    return { response: apiError(error.message, 500) }
  }
  if (!ticket) {
    return { response: apiError("Support ticket not found.", 404, "not_found") }
  }
  if (
    ctx.userType === "driver" &&
    ctx.driverId &&
    ticket.driver_id !== ctx.driverId
  ) {
    return {
      response: apiError("Forbidden: ticket belongs to another driver.", 403, "forbidden"),
    }
  }

  return { ctx, ticketId, ticket }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const verified = await verifyTicketAccess(req, id)
  if ("response" in verified) return verified.response
  const { ctx, ticketId } = verified

  const { data, error } = await ctx.supabase
    .from("support_ticket_messages")
    .select(MESSAGE_COLUMNS)
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: true })
    .limit(500)

  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Support tickets are not enabled yet.", 501, "not_enabled")
    }
    return apiError(error.message, 500)
  }

  return apiOk({ items: data ?? [] })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const verified = await verifyTicketAccess(req, id)
  if ("response" in verified) return verified.response
  const { ctx, ticketId, ticket } = verified

  if (ticket.status === "closed") {
    return apiError("This ticket is closed.", 400, "ticket_closed")
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = postMessageSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const author =
    ctx.userType === "driver"
      ? "driver"
      : parsed.data.author ?? "office"

  const { data, error } = await ctx.supabase
    .from("support_ticket_messages")
    .insert({
      ticket_id: ticketId,
      author,
      body: parsed.data.body,
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Support tickets are not enabled yet.", 501, "not_enabled")
    }
    return apiError(error.message, 400)
  }

  return apiOk(data, 201)
}
