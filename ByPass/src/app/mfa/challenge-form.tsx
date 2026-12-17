"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button, Field, Input, Notice } from "@/components/ui"
import { cleanTotpCode } from "@/lib/mfa"
import { createClient } from "@/lib/supabase/client"

/** Checks a code from the authenticator app; the session becomes aal2 and the console opens. */
export function ChallengeForm() {
  const router = useRouter()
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
    router.replace("/")
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Field label="Code" hint="Lost your phone? Ask the ByPass technical team to reset two-step sign-in for you.">
        <Input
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
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Checking…" : "Verify"}
      </Button>
    </form>
  )
}
