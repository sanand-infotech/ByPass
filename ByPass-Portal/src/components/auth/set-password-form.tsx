"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { setFirstPassword } from "@/lib/actions/first-password"
import { PASSWORD_MIN } from "@/lib/auth/password-policy"

export function SetPasswordForm({ email }: { email: string | null }) {
  const router = useRouter()
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState<{ message: string; field?: string } | null>(null)
  const [saving, setSaving] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const result = await guarded(setFirstPassword)({ newPassword, confirmPassword })
    if (!result.ok) {
      setSaving(false)
      setError({ message: result.error, field: result.field })
      return
    }
    router.replace("/home")
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {email ? (
        // Lets password managers save the new password against the right account.
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="new-password">New password</Label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          aria-invalid={error?.field === "newPassword" || undefined}
          aria-describedby="new-password-hint"
          disabled={saving}
          autoFocus
          required
        />
        <p id="new-password-hint" className="text-muted-foreground text-xs">
          At least {PASSWORD_MIN} characters, with a letter and a number.
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="confirm-password">Confirm new password</Label>
        <Input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          aria-invalid={error?.field === "confirmPassword" || undefined}
          disabled={saving}
          required
        />
      </div>
      {error ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {error.message}
        </p>
      ) : null}
      <Button type="submit" disabled={saving}>
        {saving ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Saving…
          </>
        ) : (
          "Save password and continue"
        )}
      </Button>
    </form>
  )
}
