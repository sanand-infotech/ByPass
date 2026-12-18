"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { KeyRound, Loader2, RefreshCw, ShieldCheck } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MfaEmailRecovery } from "@/components/auth/mfa-email-recovery"
import { removeMyTwoStep } from "@/lib/actions/two-step"
import { guarded } from "@/lib/client/guard-action"

type Mode = "reset" | "off" | "email"

/**
 * Settings → Security: two-step sign-in status, set up, reset the authenticator (new phone) and, when not
 * required, turn it off. Reset and turn off both need a current code from the app (checked on the server).
 */
export function TwoStepSection({ on, required }: { on: boolean; required: boolean }) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode | null>(null)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function close() {
    setMode(null)
    setCode("")
    setError(null)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!mode) return
    setBusy(true)
    setError(null)
    const res = await guarded(removeMyTwoStep)({ code, mode })
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      setCode("")
      return
    }
    close()
    if (res.next) {
      toast.success("Old authenticator removed. Scan the new QR code to finish.")
      router.replace(res.next)
    } else {
      toast.success("Two-step sign-in is off")
    }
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
    <div className="grid gap-3">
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

      {mode === "email" ? (
        <div className="bg-muted/40 rounded-lg border p-3">
          <MfaEmailRecovery then="setup" required={required} onCancel={() => setMode("reset")} />
        </div>
      ) : mode ? (
        <form onSubmit={onSubmit} className="bg-muted/40 grid gap-3 rounded-lg border p-3" noValidate>
          <p className="text-sm">
            {mode === "reset"
              ? "Moving to a new phone? Enter the current code from your old authenticator app. It is removed, then you scan a new QR code."
              : "Enter the current code from your authenticator app to turn two-step sign-in off."}
          </p>
          <div className="grid gap-1.5 sm:max-w-48">
            <Label htmlFor="two-step-code">Code from the app</Label>
            <Input
              id="two-step-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              placeholder="123456"
              className="text-center font-mono tracking-[0.3em]"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={busy}
              autoFocus
              required
            />
          </div>
          {error ? (
            <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
          {mode === "reset" ? (
            <p className="text-muted-foreground text-xs">
              Don&apos;t have your app?{" "}
              <button type="button" onClick={() => setMode("email")} className="text-foreground underline underline-offset-4">
                Verify by email instead
              </button>
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant={mode === "off" ? "destructive" : "default"} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : mode === "reset" ? "Reset authenticator" : "Turn off"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={close} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setMode("reset")}>
            <RefreshCw className="size-4" />
            Reset authenticator
          </Button>
          {required ? null : (
            <Button type="button" variant="outline" size="sm" onClick={() => setMode("off")}>
              Turn off two-step sign-in
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
