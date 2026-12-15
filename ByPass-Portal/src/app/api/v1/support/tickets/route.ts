import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyStaffWithoutDriverAccess, invalidIdParam } from "@/lib/api/auth"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const TICKET_COLUMNS =
  "id, created_at, last_message_at, category, subject, description, trip_id, passenger_id, details, status, closed_by, closed_at, resolution_note"

const createTicketSchema = z.object({
  driverId: z.number().int().positive().optional(),
  category: z.enum([
    "payment",
    "passenger",
    "trip",
    "vehicle",
    "documents",
    "app",
    "other",
  ]),
  subject: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  tripId: z.number().int().positive().nullable().optional(),
  passengerId: z.number().int().positive().nullable().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const staffDenied = denyStaffWithoutDriverAccess(ctx)
  if (staffDenied) return staffDenied
  const badDriverId = invalidIdParam(req.nextUrl.searchParams.get("driverId"))
  if (badDriverId) return badDriverId

  const requestedDriverId = req.nextUrl.searchParams.get("driverId")
  const targetDriverId =
    ctx.userType === "driver"
      ? ctx.driverId
      : requestedDriverId
        ? Number(requestedDriverId)
        : null

  if (ctx.userType === "driver" && !targetDriverId) {
    return apiError("Driver profile not found for this account.", 404, "not_found")
  }

  let query = ctx.supabase
    .from("support_tickets")
    .select(TICKET_COLUMNS)
    .eq("org_id", ctx.orgId)
    .order("last_message_at", { ascending: false })
    .limit(200)

  if (targetDriverId) query = query.eq("driver_id", targetDriverId)

  const { data, error } = await query
  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Support tickets are not enabled yet.", 501, "not_enabled")
    }
    return apiDbError(error, 500)
  }

  return apiOk({ items: data ?? [] })
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = createTicketSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const targetDriverId =
    ctx.userType === "driver" ? ctx.driverId : v.driverId ?? ctx.driverId

  if (!targetDriverId) {
    return apiError("driverId is required.", 400, "invalid_request")
  }
  if (ctx.userType === "driver" && v.driverId && v.driverId !== ctx.driverId) {
    return apiError(
      "Forbidden: drivers can only create tickets for themselves.",
      403,
      "forbidden"
    )
  }

  const { data, error } = await ctx.supabase
    .from("support_tickets")
    .insert({
      org_id: ctx.orgId,
      driver_id: targetDriverId,
      category: v.category,
      subject: v.subject,
      description: v.description,
      trip_id: v.tripId ?? null,
      passenger_id: v.passengerId ?? null,
      details: (v.details ?? {}) as never,
    })
    .select(TICKET_COLUMNS)
    .single()

  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Support tickets are not enabled yet.", 501, "not_enabled")
    }
    return apiDbError(error, 400)
  }

  return apiOk(data, 201)
}
