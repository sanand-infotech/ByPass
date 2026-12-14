import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyNonStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

const createFundingSourceSchema = z.object({
  name: z.string().min(1),
  orgName: z.string().nullable().optional(),
  contactPerson: z.string().nullable().optional(),
  contactNumber: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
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

  const { data, error } = await ctx.supabase
    .from("funding_sources")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("name")

  if (error) return apiError(error.message, 500)
  return apiOk({ items: data ?? [] })
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  if (!ctx.canDispatch) {
    return apiError(
      "Forbidden: dispatch permission required to create funding sources.",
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

  const parsed = createFundingSourceSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const { data, error } = await ctx.supabase
    .from("funding_sources")
    .insert({
      org_id: ctx.orgId,
      name: v.name,
      org_name: v.orgName ?? null,
      contact_person: v.contactPerson ?? null,
      contact_number: v.contactNumber ?? null,
      email: v.email ?? null,
      comment: v.comment ?? null,
      is_active: v.isActive,
    } as never)
    .select("*")
    .single()

  if (error) return apiError(error.message, 400)
  return apiOk(data, 201)
}
