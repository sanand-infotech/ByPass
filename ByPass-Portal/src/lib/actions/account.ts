"use server"

import { revalidatePath } from "next/cache"
import { createClient as createStatelessClient } from "@supabase/supabase-js"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { hasVerifiedTotp } from "@/lib/auth/mfa"
import { verifyMyTotpCode } from "@/lib/auth/mfa-server"
import { createClient } from "@/lib/supabase/server"
import { changePasswordSchema, profileSchema, toAddressJson } from "@/lib/validations/account"
import { describeDbError } from "@/lib/api/db-errors"

export type AccountResult = { ok: true } | { ok: false; error: string }

export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; error: string; field?: "currentPassword" | "newPassword" | "confirmPassword" | "code" }

/**
 * Changes the signed-in user's password after checking their current one (and, with two-step
 * sign-in on, a fresh authenticator code).
 * The check signs in on a throwaway, cookie-less client so the user's own
 * session is untouched; that extra session is revoked straight away.
 */
export async function changeMyPassword(input: unknown): Promise<ChangePasswordResult> {
  await requireCurrentUser()
  const parsed = changePasswordSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      ok: false,
      error: issue?.message ?? "Check the passwords.",
      field: issue?.path[0] as "currentPassword" | "newPassword" | "confirmPassword" | "code" | undefined,
    }
  }
  const { currentPassword, newPassword } = parsed.data

  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  const email = auth.user?.email
  if (!email) return { ok: false, error: "Your session has expired. Sign in again." }

  const verifier = createStatelessClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  )
  const { error: verifyError } = await verifier.auth.signInWithPassword({ email, password: currentPassword })
  if (verifyError) {
    return { ok: false, error: "Your current password isn't right.", field: "currentPassword" }
  }
  // Revoke only the check's own session, never the user's.
  await verifier.auth.signOut({ scope: "local" }).catch(() => {})

  // With two-step sign-in on, a fresh authenticator code is needed too (factors from Supabase Auth).
  if (hasVerifiedTotp(auth.user?.factors)) {
    const check = await verifyMyTotpCode(supabase, auth.user?.factors, parsed.data.code)
    if (!check.ok) return { ok: false, error: check.error, field: "code" }
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) return { ok: false, error: error.message, field: "newPassword" }
  return { ok: true }
}

/**
 * Lets a dispatcher update their own name, phone and address. Only their own
 * users row (uuid = auth uid) is touched; role, organisation and email stay
 * locked by the guard_users_update trigger.
 */
export async function updateMyProfile(input: unknown): Promise<AccountResult> {
  const user = await requireCurrentUser()
  const parsed = profileSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your details." }
  const v = parsed.data

  const supabase = await createClient()
  const { error } = await supabase
    .from("users")
    .update({ name: v.name, mobile: v.mobile || null, address: toAddressJson(v) } as never)
    .eq("uuid", user.uuid)
  if (error) return { ok: false, error: describeDbError(error).message }

  revalidatePath("/", "layout")
  return { ok: true }
}
