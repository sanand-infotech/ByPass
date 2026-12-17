import "server-only"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { NextRequest } from "next/server"

import { verifyRestApiKey } from "@/lib/api/auth"
import { hasVerifiedTotp, mfaGate, tokenAal } from "@/lib/auth/mfa"
import { apiError } from "@/lib/api/response"
import { createAdminClient } from "@/lib/supabase/admin"
import type { Database } from "@/lib/supabase/database.types"

/**
 * A request from the ByPass root console, made by one of Sanand's platform admins.
 * `admin` is the service-role client: these routes work across organisations, which RLS
 * never allows an ordinary session to do. It never leaves the server.
 */
export type PlatformContext = {
  admin: SupabaseClient<Database>
  authUserId: string
  email: string | null
}

function bearerToken(req: NextRequest): string | null {
  const dedicated = req.headers.get("x-supabase-token")?.trim()
  if (dedicated) return dedicated
  const auth = req.headers.get("authorization")?.trim()
  if (auth && auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim() || null
  return null
}

/**
 * API key + Supabase session + a row in `platform_admins` + two-step sign-in (aal2). Anything else is refused,
 * with 404-free, plain errors so the console can show them.
 */
export async function authenticatePlatformRequest(
  req: NextRequest
): Promise<{ ctx: PlatformContext } | { response: Response }> {
  const keyError = verifyRestApiKey(req)
  if (keyError) return { response: keyError }

  const token = bearerToken(req)
  if (!token) return { response: apiError("Missing Supabase session token.", 401, "missing_supabase_token") }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const admin = createAdminClient()
  if (!url || !anonKey || !admin) {
    return { response: apiError("The platform API is not configured on the server.", 503, "platform_unconfigured") }
  }

  const userClient = createClient<Database>(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await userClient.auth.getUser(token)
  if (error || !data.user) {
    return { response: apiError("Invalid or expired session. Sign in again.", 401, "invalid_supabase_token") }
  }

  const { data: row, error: lookupError } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle()
  if (lookupError) {
    return { response: apiError("Could not check platform access.", 500, "platform_lookup_failed") }
  }
  if (!row) {
    return { response: apiError("This account is not a ByPass platform admin.", 403, "not_platform_admin") }
  }

  // Two-step sign-in is required for every platform admin. The factors come from Supabase Auth (getUser),
  // the aal from the token it has just validated.
  const gate = mfaGate({ hasVerifiedFactor: hasVerifiedTotp(data.user.factors), aal: tokenAal(token), required: true })
  if (gate === "challenge") {
    return { response: apiError("Enter the code from your authenticator app first.", 401, "mfa_required") }
  }
  if (gate === "setup") {
    return { response: apiError("Set up two-step sign-in to use the root console.", 403, "mfa_setup_required") }
  }

  return { ctx: { admin, authUserId: data.user.id, email: data.user.email ?? null } }
}
