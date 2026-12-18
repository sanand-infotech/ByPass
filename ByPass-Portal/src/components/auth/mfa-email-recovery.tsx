"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Mail } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { redeemMyMfaEmailCode, sendMyMfaEmailCode } from "@/lib/actions/mfa-email"
import { guarded } from "@/lib/client/guard-action"

/**
 * "Can't use your authenticator app?": emails a 6-digit code to the account's address. Entering it removes
 * the authenticator app; `then="setup"` (or an owner) goes on to add a new one, otherwise to `next`.
 */
export function MfaEmailRecovery({
  then,
  next = "/home",
  required,
  onCancel,
}: {
  then: "setup" | "continue"
  next?: string
  required: boolean
  onCancel?: () => void
}) {
  const router = useRouter()
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<"send" | "verify" | null>(null)

  async function send() {
    setBusy("send")
    setError(null)
    const res = await guarded(sendMyMfaEmailCode)()
    setBusy(null)
    if (!res.ok) {
      setError(res.error)
      return
    }
    setSentTo(res.sentTo)
    toast.success(`Code sent to ${res.sentTo}`)
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    setBusy("verify")
    setError(null)
    const res = await guarded(redeemMyMfaEmailCode)({ code, then, next })
    if (!res.ok) {
      setBusy(null)
      setCode("")
      setError(res.error)
      return
    }
    toast.success(
      res.next === "/mfa/setup"
        ? "Authenticator removed. Set up your new one now."
        : "You're in. Two-step sign-in is now off: set it up again in Settings."
    )
    router.replace(res.next)
    router.refresh()
  }

  const outcome =
    then === "setup" || required
      ? "Entering it removes your current authenticator app, then you set up a new one."
      : "Entering it removes your authenticator app and signs you in. You can set it up again in Settings."

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        We&apos;ll email a 6-digit code to your account&apos;s address. {outcome}
      </p>
      {sentTo ? (
        <form onSubmit={verify} className="grid gap-3" noValidate>
          <div className="grid gap-1.5">
            <Label htmlFor="mfa-email-code">Code from the email sent to {sentTo}</Label>
            <Input
              id="mfa-email-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              placeholder="123456"
              className="text-center font-mono text-lg tracking-[0.4em]"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={busy !== null}
              autoFocus
              required
            />
          </div>
          {error ? (
            <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={busy !== null || !code.trim()}>
            {busy === "verify" ? <Loader2 className="size-4 animate-spin" /> : "Verify email code"}
          </Button>
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={send} disabled={busy !== null}>
              {busy === "send" ? <Loader2 className="size-4 animate-spin" /> : "Send a new code"}
            </Button>
            {onCancel ? (
              <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy !== null}>
                Use the app instead
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <>
          {error ? (
            <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={send} disabled={busy !== null}>
              {busy === "send" ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
              Email me a code
            </Button>
            {onCancel ? (
              <Button type="button" variant="ghost" onClick={onCancel} disabled={busy !== null}>
                Use the app instead
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
