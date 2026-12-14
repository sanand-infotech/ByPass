import type { Metadata } from "next"

import { AuthShell } from "@/components/auth/auth-shell"
import { LoginForm } from "@/components/auth/login-form"
import { safeRedirectPath } from "@/lib/security/ip"

export const metadata: Metadata = { title: "Sign in" }

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const params = await searchParams
  const nextParam = Array.isArray(params.next) ? params.next[0] : params.next
  // Only same-site paths: "//evil.example" would otherwise send people to another site after signing in.
  const redirectTo = safeRedirectPath(nextParam)

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in with your Urbroute admin or dispatcher account."
      footer={
        <p className="text-muted-foreground bg-surface-sunken/70 rounded-xl border px-4 py-3 text-center text-xs leading-relaxed">
          Driver and passenger accounts should use the mobile apps instead.
        </p>
      }
    >
      <LoginForm redirectTo={redirectTo} />
    </AuthShell>
  )
}
