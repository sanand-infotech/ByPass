import type { NextRequest } from "next/server"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { data, error } = await ctx.supabase
    .from("payment_profiles")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("priority", { ascending: true })
    .order("id", { ascending: true })

  if (error) return apiError(error.message, 500)
  return apiOk({ items: data ?? [] })
}
