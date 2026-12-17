import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { mfaRoute } from "@/lib/mfa"
import { portal } from "@/lib/portal"
import { MfaShell } from "../shell"
import { SetupForm } from "./setup-form"

export const metadata: Metadata = { title: "Set up two-step sign-in" }
export const dynamic = "force-dynamic"

export default async function MfaSetupPage() {
  // Only platform admins who still need an authenticator get here (the portal answers mfa_setup_required).
  const route = mfaRoute(await portal("/me"))
  if (route !== "/mfa/setup") redirect(route)
  return (
    <MfaShell
      title="Set up two-step sign-in"
      description="The root console needs a code from an authenticator app on your phone at each sign-in, as well as your password."
    >
      <SetupForm />
    </MfaShell>
  )
}
