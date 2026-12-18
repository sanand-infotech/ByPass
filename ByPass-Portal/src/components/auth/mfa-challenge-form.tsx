"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cleanTotpCode } from "@/lib/auth/mfa"
import { createClient } from "@/lib/supabase/client"
import { MfaEmailRecovery } from "@/components/auth/mfa-email-recovery"

/** Verifies a code from the authenticator app; the session becomes aal2 and the console opens. */
export function MfaChallengeForm({ next, required = false }: { next: string; required?: boolean }) {
  const router = useRouter()
  const [byEmail, setByEmail] = useState(false)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    const clean = cleanTotpCode(code)
    if (!clean) {
      setError("Enter the 6-digit code from your authenticator app.")
      return
    }
    setBusy(true)
    setError(null)
    const supabase = createClient()
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
    const factor = factors?.totp.find((f) => f.status === "verified")
    if (listError || !factor) {
      setBusy(false)
      setError("We couldn't find your authenticator. Sign out and sign in again.")
      return
    }
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: clean })
    if (verifyError) {
      setBusy(false)
      setCode("")
      setError(
        /rate|too many/i.test(verifyError.message)
          ? "Too many attempts. Wait a minute, then try again."
          : "That code isn't right or has expired. Enter the current code from the app."
      )
      return
    }
    router.replace(next)
    router.refresh()
  }

  if (byEmail) return <MfaEmailRecovery then="continue" next={next} required={required} onCancel={() => setByEmail(false)} />

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <div className="grid gap-1.5">
        <Label htmlFor="mfa-code">Code</Label>
        <Input
          id="mfa-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          placeholder="123456"
          className="text-center font-mono text-lg tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={busy}
          autoFocus
          required
        />
        <p className="text-muted-foreground text-xs">
          Can&apos;t use your app?{" "}
          <button type="button" onClick={() => setByEmail(true)} className="text-foreground underline underline-offset-4">
            Get a code by email
          </button>
        </p>
      </div>
      {error ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : "Verify"}
      </Button>
    </form>
  )
}
