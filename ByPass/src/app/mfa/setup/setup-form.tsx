"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { Button, Field, Input, Notice } from "@/components/ui"
import { cleanTotpCode, crispQrDataUrl } from "@/lib/mfa"
import { createClient } from "@/lib/supabase/client"

const ISSUER = "ByPass Console"

type Enrolment = { factorId: string; qrCode: string; secret: string }

/**
 * Adds an authenticator app: a QR code (or a key to type in), then one code to confirm it.
 * Earlier unfinished set-ups are removed first. On success the session is aal2.
 */
export function SetupForm() {
  const router = useRouter()
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function start() {
      const supabase = createClient()
      const { data: existing } = await supabase.auth.mfa.listFactors()
      for (const f of existing?.all ?? []) {
        if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id })
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        issuer: ISSUER,
        friendlyName: `Console ${new Date().toISOString().slice(0, 16)}`,
      })
      if (cancelled) return
      if (error || !data) {
        setLoadError("We couldn't start the set-up. Try again.")
        return
      }
      setEnrolment({ factorId: data.id, qrCode: crispQrDataUrl(data.totp.qr_code), secret: data.totp.secret })
    }
    void start()
    return () => {
      cancelled = true
    }
  }, [attempt])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!enrolment) return
    const clean = cleanTotpCode(code)
    if (!clean) {
      setError(`Enter the 6-digit code the app shows for ${ISSUER}.`)
      return
    }
    setBusy(true)
    setError(null)
    const { error: verifyError } = await createClient().auth.mfa.challengeAndVerify({ factorId: enrolment.factorId, code: clean })
    if (verifyError) {
      setBusy(false)
      setCode("")
      setError("That code isn't right. Check the app shows the new entry, then enter its current code.")
      return
    }
    router.replace("/")
    router.refresh()
  }

  if (loadError) {
    return (
      <div className="grid gap-3">
        <Notice tone="error">{loadError}</Notice>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setLoadError(null)
            setAttempt((n) => n + 1)
          }}
        >
          Try again
        </Button>
      </div>
    )
  }

  if (!enrolment) return <p className="py-10 text-center text-sm text-muted">Preparing your QR code…</p>

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted">
        <li>Install an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
        <li>In the app, add an account and scan this QR code.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {/* The white margin (quiet zone) is part of the QR code: without it, scanners can't find the edges. */}
      <div className="flex justify-center">
        {/* Supabase returns the QR code as an SVG data URL: next/image adds nothing here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={enrolment.qrCode}
          alt={`QR code to add ${ISSUER} to your authenticator app`}
          width={200}
          height={200}
          className="box-content rounded-lg bg-white p-4"
        />
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Can&apos;t scan? Enter this key instead</summary>
        <p className="mt-2 rounded-md bg-canvas px-3 py-2 font-mono text-xs break-all select-all">
          {enrolment.secret.replace(/(.{4})/g, "$1 ").trim()}
        </p>
      </details>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Field label="Code from the app">
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          placeholder="123456"
          className="text-center font-mono text-lg tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={busy}
          required
        />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Checking…" : "Turn on two-step sign-in"}
      </Button>
    </form>
  )
}
