import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { AuthShell } from "@/components/auth/auth-shell"
import { MfaSetupForm } from "@/components/auth/mfa-setup-form"
import { signOut } from "@/lib/auth/actions"
import { getMfaState } from "@/lib/auth/mfa-server"

export const metadata: Metadata = { title: "Set up two-step sign-in" }

// Adds an authenticator app. Owners are sent here until they have one; anyone else can come from Settings.
export default async function MfaSetupPage() {
  const state = await getMfaState()
  if (!state) redirect("/login")
  if (state.hasVerifiedFactor) redirect(state.aal === "aal2" ? "/settings" : "/mfa")

  return (
    <AuthShell
      title="Set up two-step sign-in"
      description={
        state.required
          ? "As the owner of your organization, you need a code from an authenticator app each time you sign in. It takes a minute."
          : "Each time you sign in, you'll also enter a code from an authenticator app on your phone."
      }
      footer={
        state.required ? (
          <form action={signOut} className="text-center">
            <button
              type="submit"
              className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
            >
              Sign out
            </button>
          </form>
        ) : (
          <p className="text-center">
            <Link
              href="/settings"
              className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
            >
              Not now
            </Link>
          </p>
        )
      }
    >
      <MfaSetupForm issuer="ByPass" />
    </AuthShell>
  )
}
