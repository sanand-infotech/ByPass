import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AuthShell } from "@/components/auth/auth-shell"
import { MfaChallengeForm } from "@/components/auth/mfa-challenge-form"
import { signOut } from "@/lib/auth/actions"
import { getMfaState } from "@/lib/auth/mfa-server"
import { safeRedirectPath } from "@/lib/security/ip"

export const metadata: Metadata = { title: "Enter your code" }

// Second step of signing in for accounts with an authenticator app. The proxy sends people here until the
// session has entered a code.
export default async function MfaPage({ searchParams }: PageProps<"/mfa">) {
  const params = await searchParams
  const next = safeRedirectPath(Array.isArray(params.next) ? params.next[0] : params.next)

  const state = await getMfaState()
  if (!state) redirect("/login")
  if (!state.hasVerifiedFactor) redirect(state.required ? "/mfa/setup" : next)
  if (state.aal === "aal2") redirect(next)

  return (
    <AuthShell
      title="Enter your code"
      description="Open your authenticator app and enter the 6-digit code for ByPass."
      footer={
        <form action={signOut} className="text-center">
          <button
            type="submit"
            className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
          >
            Sign out
          </button>
        </form>
      }
    >
      <MfaChallengeForm next={next} required={state.required} />
    </AuthShell>
  )
}
