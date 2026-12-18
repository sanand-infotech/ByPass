import "server-only"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { NextRequest } from "next/server"

import { extractSupabaseToken, verifyRestApiKey } from "@/lib/api/auth"
import { apiDbError, apiError } from "@/lib/api/response"
import type { Database } from "@/lib/supabase/database.types"
import { describeMobilityError } from "@/lib/mobility/rules"

/**
 * A request from a pilot or passenger (or an org user adding a mobility role). Unlike
 * authenticateRestRequest, no `public.users` row is needed: pilots and passengers have no org.
 *
 * Both clients carry the caller's own session, so RLS and auth.uid() apply to every query and
 * every mobility function checks the caller itself. No service role here.
 */
export type MobilityCtx = {
  /** User-scoped client on the `mobility` schema. */
  db: SupabaseClient<any, "mobility", any> // eslint-disable-line @typescript-eslint/no-explicit-any
  /** User-scoped client on `public` (org role lookup). */
  sb: SupabaseClient<Database>
  authUserId: string
  email: string | null
}

export async function authenticateMobilityRequest(
  req: NextRequest
): Promise<{ ctx: MobilityCtx } | { response: Response }> {
  const keyError = verifyRestApiKey(req)
  if (keyError) return { response: keyError }

  const token = extractSupabaseToken(req)
  if (!token) {
    return { response: apiError("Missing Supabase session token.", 401, "missing_supabase_token") }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    return { response: apiError("Supabase client environment is not configured.", 500) }
  }

  const options = {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  }
  const sb = createClient<Database>(url, anonKey, options)
  const { data, error } = await sb.auth.getUser(token)
  if (error || !data.user) {
    return { response: apiError("Invalid or expired session. Sign in again.", 401, "invalid_supabase_token") }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createClient<any, "mobility">(url, anonKey, { ...options, db: { schema: "mobility" } })
  return { ctx: { db, sb, authUserId: data.user.id, email: data.user.email ?? null } }
}

/** A failed mobility query or function call as an API error (see describeMobilityError). */
export function mobilityDbError(
  err: { code?: string | null; message?: string | null; details?: string | null } | null | undefined
) {
  const described = describeMobilityError(err)
  if (described) return apiError(described.message, described.status, described.code)
  return apiDbError(err ?? null)
}

/** Everything the app needs after sign-in to decide where to go: onboarding, a role home, or the org app. */
export async function loadMe(ctx: MobilityCtx) {
  const [account, roles, pilot, orgUser, admin] = await Promise.all([
    ctx.db
      .from("accounts")
      .select("id, name, email, mobile, city_id, emergency_name, emergency_phone, photo_path, status, suspended_reason")
      .eq("id", ctx.authUserId)
      .maybeSingle(),
    ctx.db.from("account_roles").select("role, status, suspended_reason").eq("account_id", ctx.authUserId),
    ctx.db
      .from("pilot_profiles")
      .select("verification, rejection_reason, quick_ride_enabled, parcels_enabled")
      .eq("account_id", ctx.authUserId)
      .maybeSingle(),
    ctx.sb.from("users").select("org_id, user_type, is_active").eq("uuid", ctx.authUserId).maybeSingle(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (ctx.sb as any).rpc("is_platform_admin") as Promise<{ data: boolean | null }>,
  ])
  const failed = account.error ?? roles.error ?? pilot.error
  if (failed) return { error: failed }

  const a = account.data
  const p = pilot.data
  const org = orgUser.data
  return {
    data: {
      onboardingRequired: !a,
      account: a
        ? {
            id: a.id,
            name: a.name,
            email: a.email,
            mobile: a.mobile,
            cityId: a.city_id,
            emergencyName: a.emergency_name,
            emergencyPhone: a.emergency_phone,
            photoPath: a.photo_path,
            status: a.status,
            suspendedReason: a.suspended_reason,
          }
        : null,
      roles: (roles.data ?? []).map((r) => ({ role: r.role, status: r.status, suspendedReason: r.suspended_reason })),
      pilot: p
        ? {
            verification: p.verification,
            rejectionReason: p.rejection_reason,
            quickRide: p.quick_ride_enabled,
            parcels: p.parcels_enabled,
          }
        : null,
      // "Organization" shows in the role switcher only when the office created this login.
      organization:
        org && org.org_id && org.is_active !== false ? { orgId: org.org_id, userType: org.user_type } : null,
      superAdmin: admin.data === true,
    },
  }
}
