"use server"

import { createClient as createStatelessClient } from "@supabase/supabase-js"

import { createClient } from "@/lib/supabase/server"
import type { FormState } from "../org-actions"

const text = (f: FormData, k: string) => String(f.get(k) ?? "")

/** Checks the current password, then sets the new one on the signed-in account. */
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

  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) return { status: "error", error: error.message }
  return { status: "done", message: "Password changed. Use the new one next time you sign in." }
}
