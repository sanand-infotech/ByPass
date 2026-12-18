"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cleanTotpCode, crispQrDataUrl } from "@/lib/auth/mfa"
import { createClient } from "@/lib/supabase/client"

type Enrolment = { factorId: string; qrCode: string; secret: string }

/**
 * Adds an authenticator app: shows a QR code (and the key for typing in), then checks one code. Earlier
 * unfinished set-ups are removed first so the new one can be added. On success the session is aal2.
 */
export function MfaSetupForm({ issuer }: { issuer: string }) {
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
        issuer,
        friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16)}`,
      })
      if (cancelled) return
      if (error || !data) {
        setLoadError("We couldn't start the set-up. Refresh the page to try again.")
        return
      }
      setEnrolment({ factorId: data.id, qrCode: crispQrDataUrl(data.totp.qr_code), secret: data.totp.secret })
    }
    void start()
    return () => {
      cancelled = true
    }
  }, [issuer, attempt])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!enrolment) return
    const clean = cleanTotpCode(code)
    if (!clean) {
      setError(`Enter the 6-digit code the app shows for ${issuer}.`)
      return
    }
    setBusy(true)
    setError(null)
    const supabase = createClient()
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolment.factorId, code: clean })
    if (verifyError) {
      setBusy(false)
      setCode("")
      setError("That code isn't right. Check the app shows the new entry, then enter its current code.")
      return
    }
    router.replace("/home")
    router.refresh()
  }

  if (loadError) {
    return (
      <div className="grid gap-3">
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {loadError}
        </p>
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

  if (!enrolment) {
    return (
      <div className="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm">
        <Loader2 className="size-4 animate-spin" /> Preparing your QR code…
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <ol className="text-muted-foreground grid list-decimal gap-1 pl-5 text-sm">
        <li>Install an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
        <li>In the app, add an account and scan this QR code.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {/* The white margin (quiet zone) is part of the QR code: without it, scanners can't find the edges on a dark page. */}
      <div className="flex justify-center">
        {/* Supabase returns the QR code as an SVG data URL: next/image adds nothing here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={enrolment.qrCode}
          alt={`QR code to add ${issuer} to your authenticator app`}
          width={200}
          height={200}
          className="box-content rounded-lg bg-white p-4"
        />
      </div>
      <details className="text-sm">
        <summary className="text-muted-foreground cursor-pointer">Can&apos;t scan? Enter this key instead</summary>
        <p className="bg-muted mt-2 rounded-md px-3 py-2 font-mono text-xs break-all select-all">
          {enrolment.secret.replace(/(.{4})/g, "$1 ").trim()}
        </p>
      </details>
      <div className="grid gap-1.5">
        <Label htmlFor="mfa-setup-code">Code from the app</Label>
        <Input
          id="mfa-setup-code"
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
      </div>
      {error ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : "Turn on two-step sign-in"}
      </Button>
    </form>
  )
}
