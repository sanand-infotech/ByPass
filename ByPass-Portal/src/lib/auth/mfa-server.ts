import "server-only"

import { hasVerifiedTotp, type Aal } from "@/lib/auth/mfa"
import { createClient } from "@/lib/supabase/server"

export type MfaState = {
  email: string | null
  /** The account has a verified authenticator app. */
  hasVerifiedFactor: boolean
  /** aal2 once this sign-in entered a code. */
  aal: Aal
  /** Owners must use two-step sign-in. */
  required: boolean
}

/**
 * Two-step sign-in state of the signed-in user, for the /mfa pages and Settings. Factors come from
 * Supabase Auth (getUser), not the cookie. Null when nobody is signed in.
 */
export async function getMfaState(): Promise<MfaState | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const [{ data: assurance }, { data: row }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.from("users").select("org_id").eq("uuid", user.id).maybeSingle(),
  ])
  let required = false
  if (row?.org_id) {
    const { data: org } = await supabase.from("org").select("admin").eq("id", row.org_id).maybeSingle()
    required = !!org?.admin && org.admin === user.id
  }

  return {
    email: user.email ?? null,
    hasVerifiedFactor: hasVerifiedTotp(user.factors),
    aal: assurance?.currentLevel === "aal2" ? "aal2" : "aal1",
    required,
  }
}
