import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { mfaRoute } from "@/lib/mfa"
import { portal } from "@/lib/portal"
import { ChallengeForm } from "./challenge-form"
import { MfaShell } from "./shell"

export const metadata: Metadata = { title: "Two-step sign-in" }
export const dynamic = "force-dynamic"

export default async function MfaPage() {
  // The portal decides: a code is needed only when it answers mfa_required.
  const route = mfaRoute(await portal("/me"))
  if (route !== "/mfa") redirect(route)
  return (
    <MfaShell title="Two-step sign-in" description="Open your authenticator app and enter the 6-digit code for ByPass Console.">
      <ChallengeForm />
    </MfaShell>
  )
}
