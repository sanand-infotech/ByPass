"use server"

import { revalidatePath } from "next/cache"

import { verifiedTotpIds } from "@/lib/auth/mfa"
import { getMfaState, verifyMyTotpCode } from "@/lib/auth/mfa-server"
import { createClient } from "@/lib/supabase/server"

export type RemoveTwoStepResult = { ok: true; next: string | null } | { ok: false; error: string }

/**
 * Removes the signed-in user's own authenticator app after a fresh code from it.
 * - "reset": for a new phone; they go straight to /mfa/setup to add the new one.
 * - "off": turns two-step sign-in off (not allowed when it's required, e.g. for owners).
 * Lost phone (no code) is handled by the owner in Team & Access instead.
 */
export async function removeMyTwoStep(input: { code?: unknown; mode?: unknown }): Promise<RemoveTwoStepResult> {
  const mode = input?.mode === "off" ? "off" : "reset"
  const state = await getMfaState()
  if (!state) return { ok: false, error: "Your session has expired. Sign in again." }
  if (!state.hasVerifiedFactor) return { ok: false, error: "Two-step sign-in isn't on for this account." }
  if (mode === "off" && state.required) {
    return { ok: false, error: "Owners must keep two-step sign-in on. Use Reset authenticator to move it to a new phone." }
  }

  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return { ok: false, error: "Your session has expired. Sign in again." }
  const check = await verifyMyTotpCode(supabase, auth.user.factors, input?.code)
  if (!check.ok) return check

  // Verified factors first need the aal2 session the code just gave; unfinished ones go too.
  const ids = new Set(verifiedTotpIds(auth.user.factors))
  const { data: all } = await supabase.auth.mfa.listFactors()
  for (const f of all?.all ?? []) if (f.factor_type === "totp") ids.add(f.id)
  for (const factorId of ids) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId })
    if (error) return { ok: false, error: "Couldn't remove the authenticator. Sign out and in again, then try once more." }
  }
  await supabase.auth.refreshSession()
  revalidatePath("/settings")
  return { ok: true, next: mode === "reset" ? "/mfa/setup" : null }
}
