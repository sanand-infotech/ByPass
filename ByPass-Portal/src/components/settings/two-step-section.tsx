"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { KeyRound, Loader2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"

/** Settings → Security: two-step sign-in status, set up, and (when not required) turn off. */
export function TwoStepSection({ on, required }: { on: boolean; required: boolean }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function turnOff() {
    setBusy(true)
    const supabase = createClient()
    const { data } = await supabase.auth.mfa.listFactors()
    for (const f of data?.all ?? []) {
      if (f.factor_type !== "totp") continue
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id })
      if (error) {
        setBusy(false)
        toast.error("Couldn't turn off two-step sign-in. Sign out and in again, then try once more.")
        return
      }
    }
    await supabase.auth.refreshSession()
    setBusy(false)
    setConfirming(false)
    toast.success("Two-step sign-in is off")
    router.refresh()
  }

  if (!on) {
    return (
      <div className="grid gap-2">
        <p className="text-sm">
          <span className="font-medium">Two-step sign-in is off.</span>{" "}
          <span className="text-muted-foreground">Add a code from an authenticator app to every sign-in.</span>
        </p>
        <Button asChild variant="outline" size="sm" className="justify-self-start">
          <Link href="/mfa/setup">
            <KeyRound className="size-4" />
            Set up two-step sign-in
          </Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-2">
      <p className="flex items-start gap-2 text-sm">
        <ShieldCheck className="text-success mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          <span className="font-medium">Two-step sign-in is on.</span>{" "}
          <span className="text-muted-foreground">
            {required
              ? "Required for organization owners."
              : "You enter a code from your authenticator app each time you sign in."}
          </span>
        </span>
      </p>
      {required ? null : confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-sm">Turn it off?</span>
          <Button type="button" variant="destructive" size="sm" onClick={turnOff} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : "Turn off"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setConfirming(true)}>
          Turn off two-step sign-in
        </Button>
      )}
    </div>
  )
}
