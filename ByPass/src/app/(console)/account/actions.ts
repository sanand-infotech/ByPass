"use server"

import { createClient as createStatelessClient } from "@supabase/supabase-js"
import { redirect } from "next/navigation"

import { cleanTotpCode, verifiedTotpIds } from "@/lib/mfa"
import { createClient } from "@/lib/supabase/server"
import type { FormState } from "../org-actions"

const text = (f: FormData, k: string) => String(f.get(k) ?? "")

type ServerClient = Awaited<ReturnType<typeof createClient>>

/** A fresh code from the authenticator app, checked on the server with the user's own session. */
async function verifyCode(supabase: ServerClient, factors: unknown, raw: string): Promise<string | null> {
  const factorId = verifiedTotpIds(factors)[0]
  if (!factorId) return "Two-step sign-in isn't set up for this account."
  const code = cleanTotpCode(raw)
  if (!code) return "Enter the 6-digit code from your authenticator app."
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
  if (!error) return null
  return /rate|too many/i.test(error.message)
    ? "Too many attempts. Wait a minute, then try again."
    : "That code isn't right or has expired. Enter the current code from the app."
}

/** Checks the current password and a fresh authenticator code, then sets the new password. */
export async function changePassword(_prev: FormState, f: FormData): Promise<FormState> {
  const current = text(f, "current")
  const next = text(f, "next")
  const confirm = text(f, "confirm")
  if (next.length < 10) return { status: "error", error: "Use at least 10 characters." }
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return { status: "error", error: "Use letters and at least one number." }
  if (next !== confirm) return { status: "error", error: "The new passwords don't match." }
  if (next === current) return { status: "error", error: "Choose a password different from the current one." }

  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  const email = data.user?.email
  if (!email) return { status: "error", error: "Your session has ended. Sign in again." }

  // Verify the current password without touching this browser's session.
  const check = createStatelessClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error: signInError } = await check.auth.signInWithPassword({ email, password: current })
  if (signInError) return { status: "error", error: "Your current password isn't right." }
  await check.auth.signOut({ scope: "local" })

  // Platform admins always have two-step sign-in: a fresh code is needed too.
  const codeError = await verifyCode(supabase, data.user?.factors, text(f, "code"))
  if (codeError) return { status: "error", error: codeError }

  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) return { status: "error", error: error.message }
  return { status: "done", message: "Password changed. Use the new one next time you sign in." }
}

/**
 * New phone: after a current code from the old authenticator, removes it and opens /mfa/setup to add the
 * new one. (Lost phone: the factor is removed in the Supabase dashboard instead.)
 */
export async function resetMyAuthenticator(_prev: FormState, f: FormData): Promise<FormState> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return { status: "error", error: "Your session has ended. Sign in again." }
  const codeError = await verifyCode(supabase, data.user.factors, text(f, "code"))
  if (codeError) return { status: "error", error: codeError }

  const ids = new Set(verifiedTotpIds(data.user.factors))
  const { data: all } = await supabase.auth.mfa.listFactors()
  for (const factor of all?.all ?? []) if (factor.factor_type === "totp") ids.add(factor.id)
  for (const factorId of ids) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId })
    if (error) return { status: "error", error: "Couldn't remove the authenticator. Sign out and in again, then try once more." }
  }
  await supabase.auth.refreshSession()
  redirect("/mfa/setup")
}
