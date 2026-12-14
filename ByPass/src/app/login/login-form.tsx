"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button, Field, Input, Notice } from "@/components/ui"
import { createClient } from "@/lib/supabase/client"

export function LoginForm({ next, initialError }: { next: string; initialError: string | null }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(initialError)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const { error: signInError } = await createClient().auth.signInWithPassword({
      email: String(form.get("email") ?? "").trim(),
      password: String(form.get("password") ?? ""),
    })
    if (signInError) {
      setBusy(false)
      setError(signInError.message === "Invalid login credentials" ? "Wrong email or password." : signInError.message)
      return
    }
    router.replace(next)
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="mt-5 grid gap-4">
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Field label="Email">
        <Input name="email" type="email" autoComplete="username" required />
      </Field>
      <Field label="Password">
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  )
}
