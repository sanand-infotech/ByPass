import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, denyNonStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const patchFundingSourceSchema = z.object({
  name: z.string().min(1).optional(),
  orgName: z.string().nullable().optional(),
  contactPerson: z.string().nullable().optional(),
  contactNumber: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
  comment: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const sourceId = Number(id)
  if (!sourceId) return apiError("Invalid funding source id.", 400, "invalid_request")
  const denied = denyNonStaff(ctx)
  if (denied) return denied
  const { data, error } = await ctx.supabase
    .from("funding_sources")
    .select("*")
    .eq("id", sourceId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (error) return apiDbError(error, 500)
  if (!data) return apiError("Funding source not found.", 404, "not_found")
  return apiOk(data)
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  if (!ctx.canDispatch) {
    return apiError(
      "Forbidden: dispatch permission required to update funding sources.",
      403,
      "forbidden"
    )
  }

  const { id } = await params
  const sourceId = Number(id)
  if (!sourceId) return apiError("Invalid funding source id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = patchFundingSourceSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const patch: Record<string, unknown> = {}
  if (v.name !== undefined) patch.name = v.name
  if (v.orgName !== undefined) patch.org_name = v.orgName
  if (v.contactPerson !== undefined) patch.contact_person = v.contactPerson
  if (v.contactNumber !== undefined) patch.contact_number = v.contactNumber
  if (v.email !== undefined) patch.email = v.email
  if (v.comment !== undefined) patch.comment = v.comment
  if (v.isActive !== undefined) patch.is_active = v.isActive

  if (Object.keys(patch).length === 0) {
    return apiError("No updatable fields provided.", 400, "invalid_request")
  }

  const { data, error } = await ctx.supabase
    .from("funding_sources")
    .update(patch as never)
    .eq("id", sourceId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .maybeSingle()

  if (error) return apiDbError(error, 400)
  if (!data) return apiError("Funding source not found.", 404, "not_found")
  return apiOk(data)
}
