import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AuthShell } from "@/components/auth/auth-shell"
import { SetPasswordForm } from "@/components/auth/set-password-form"
import { signOut } from "@/lib/auth/actions"
import { stillOnTemporaryPassword } from "@/lib/auth/current-user"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Choose a new password" }

// First sign-in with a temporary password (new team members). The console sends people here until
// they've chosen their own password.
export default async function SetPasswordPage() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const authUserId = data?.claims?.sub
  if (!authUserId) redirect("/login")
  if (!(await stillOnTemporaryPassword(authUserId, data?.claims?.app_metadata))) redirect("/home")

  return (
    <AuthShell
      title="Choose a new password"
      description="You signed in with a temporary password. Pick your own to continue; the temporary one stops working."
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
      <SetPasswordForm email={typeof data?.claims?.email === "string" ? data.claims.email : null} />
    </AuthShell>
  )
}
