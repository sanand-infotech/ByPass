"use client"

import { guarded } from "@/lib/client/guard-action"

import { useEffect, useState } from "react"
import Link from "next/link"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { Loader2, MailCheck } from "lucide-react"
import type { z } from "zod"

import { Button } from "@/components/ui/button"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { requestTemporaryPassword } from "@/lib/actions/password-reset"
import { TEMP_PASSWORD_RESEND_SECONDS } from "@/lib/auth/temporary-password-reset-policy"
import { resetEmailSchema } from "@/lib/validations/password-reset"

/**
 * Forgot password: email → a temporary password arrives by email → sign in with it → the portal asks
 * for a new password (/set-password). Only active portal accounts get an email (see requestTemporaryPassword).
 */
export function ResetPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [resendIn, setResendIn] = useState(0)
  const [resending, setResending] = useState(false)

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  async function send(address: string): Promise<boolean> {
    setError(null)
    setNotice(null)
    const result = await guarded(requestTemporaryPassword)({ email: address })
    if (!result.ok) {
      setError(result.error)
      return false
    }
    setSentTo(result.email)
    setResendIn(TEMP_PASSWORD_RESEND_SECONDS)
    return true
  }

  if (!sentTo) {
    return (
      <EmailStep
        error={error}
        onSubmit={async (address) => {
          await send(address)
        }}
      />
    )
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-col items-center gap-3 py-2 text-center">
        <MailCheck className="text-success size-8" aria-hidden />
        <p className="text-sm">
          We emailed a temporary password to <span className="font-medium break-all">{sentTo}</span>.
        </p>
        <p className="text-muted-foreground text-sm">
          Sign in with it, and you&apos;ll be asked to choose a new password straight away. Your old password no
          longer works.
        </p>
      </div>
      {error ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}
      {notice ? <p className="text-muted-foreground text-center text-sm">{notice}</p> : null}
      <Button asChild className="w-full">
        <Link href="/login">Go to sign in</Link>
      </Button>
      <div className="flex items-center justify-between gap-3 text-sm">
        <button
          type="button"
          onClick={() => {
            setSentTo(null)
            setError(null)
            setNotice(null)
          }}
          className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
        >
          Use a different email
        </button>
        <button
          type="button"
          disabled={resendIn > 0 || resending}
          onClick={async () => {
            setResending(true)
            if (await send(sentTo)) setNotice("A new temporary password is on its way. Use the newest email.")
            setResending(false)
          }}
          className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline disabled:no-underline disabled:opacity-60"
        >
          {resending ? "Sending…" : resendIn > 0 ? `Send again in ${resendIn}s` : "Send again"}
        </button>
      </div>
    </div>
  )
}

function EmailStep({ error, onSubmit }: { error: string | null; onSubmit: (email: string) => Promise<void> }) {
  const form = useForm<z.input<typeof resetEmailSchema>, unknown, z.output<typeof resetEmailSchema>>({
    resolver: zodResolver(resetEmailSchema),
    defaultValues: { email: "" },
  })
  const submitting = form.formState.isSubmitting
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((v) => onSubmit(v.email))} className="grid gap-5">
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Email</FormLabel>
              <FormControl>
                <Input type="email" autoComplete="email" autoFocus disabled={submitting} {...field} />
              </FormControl>
              <FormDescription>The email you sign in to the portal with.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        {error ? (
          <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : "Email me a temporary password"}
        </Button>
      </form>
    </Form>
  )
}
