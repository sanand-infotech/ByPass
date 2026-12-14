import { randomUUID } from "node:crypto"
import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyNonStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const createPassengerSchema = z.object({
  name: z.string().min(1),
  mobile: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
  clientCode: z.string().nullable().optional(),
  address: z.record(z.string(), z.unknown()).nullable().optional(),
  comment: z.string().nullable().optional(),
  isActive: z.boolean().optional().default(true),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const denied = denyNonStaff(ctx)
  if (denied) return denied

  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 50))
  const offset = Math.max(0, Number(req.nextUrl.searchParams.get("offset")) || 0)

  const { data: rows, count, error } = await ctx.supabase
    .from("passengers")
    .select("id, uuid, dob, client_code, comment, is_active", { count: "exact" })
    .eq("org_id", ctx.orgId)
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1)

  if (error) return apiError(error.message, 500)

  const uuids = (rows ?? [])
    .map((p) => p.uuid)
    .filter((u): u is string => Boolean(u))
  const { data: users } = uuids.length
    ? await ctx.supabase
        .from("users")
        .select("uuid, name, email, mobile, address")
        .in("uuid", uuids)
    : { data: [] }

  const userMap = new Map((users ?? []).map((u) => [u.uuid, u]))
  const q = req.nextUrl.searchParams.get("q")?.trim().toLowerCase()

  const items = (rows ?? [])
    .map((r) => {
      const u = r.uuid ? userMap.get(r.uuid) : undefined
      return {
        ...r,
        name: u?.name ?? null,
        email: u?.email ?? null,
        mobile: u?.mobile ?? null,
        address: u?.address ?? null,
      }
    })
    .filter((item) => {
      if (!q) return true
      return (
        (item.name ?? "").toLowerCase().includes(q) ||
        (item.mobile ?? "").toLowerCase().includes(q) ||
        (item.client_code ?? "").toLowerCase().includes(q)
      )
    })

  return apiOk({ items, limit, offset, total: count ?? items.length })
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  if (!ctx.canManagePassengers) {
    return apiError(
      "Forbidden: passenger management permission required.",
      403,
      "forbidden"
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = createPassengerSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const passengerUuid = randomUUID()

  const { error: userErr } = await ctx.supabase.from("users").insert({
    uuid: passengerUuid,
    org_id: ctx.orgId,
    name: v.name,
    mobile: v.mobile ?? null,
    email: v.email ?? null,
    address: v.address ?? null,
    user_type: "passenger",
    is_active: v.isActive,
  } as never)

  if (userErr) return apiError(userErr.message, 400)

  const { data: passenger, error: passErr } = await ctx.supabase
    .from("passengers")
    .insert({
      uuid: passengerUuid,
      org_id: ctx.orgId,
      client_code: v.clientCode ?? null,
      comment: v.comment ?? null,
      is_active: v.isActive,
    } as never)
    .select("*")
    .single()

  if (passErr) {
    await ctx.supabase.from("users").delete().eq("uuid", passengerUuid)
    return apiError(passErr.message, 400)
  }

  return apiOk(
    {
      ...passenger,
      name: v.name,
      email: v.email ?? null,
      mobile: v.mobile ?? null,
      address: v.address ?? null,
    },
    201
  )
}
