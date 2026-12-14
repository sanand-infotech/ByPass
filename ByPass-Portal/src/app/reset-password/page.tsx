import Link from "next/link"
import type { Metadata } from "next"

import { AuthShell } from "@/components/auth/auth-shell"
import { ResetPasswordForm } from "@/components/auth/reset-password-form"

export const metadata: Metadata = { title: "Reset password" }

// Email → verification code (Supabase recovery OTP) → new password, like the Flutter
// desktop admin's reset flow. A code is only sent to active portal (desktop) accounts.
export default function ResetPasswordPage() {
  return (
    <AuthShell
      title="Reset your password"
      description="We'll email you a verification code, then you can choose a new password."
      footer={
        <p className="text-center">
          <Link
            href="/login"
            className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
          >
            Back to sign in
          </Link>
        </p>
      }
    >
      <ResetPasswordForm />
    </AuthShell>
  )
}
