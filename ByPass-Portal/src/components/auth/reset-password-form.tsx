"use client"

import { guarded } from "@/lib/client/guard-action"

import { useEffect, useState } from "react"
import Link from "next/link"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { CheckCircle2, Loader2 } from "lucide-react"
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
import { requestPasswordResetCode } from "@/lib/actions/password-reset"
import { createClient } from "@/lib/supabase/client"
import {
  isRateLimited,
  resetCodeSchema,
  resetEmailSchema,
  resetNewPasswordSchema,
} from "@/lib/validations/password-reset"

type Step = "email" | "code" | "password" | "done"

/** Supabase allows one code per address every 60 seconds. */
const RESEND_AFTER_SECONDS = 60

/**
 * Forgot password: email → verification code from the email → new password.
 * A code is only sent when the email belongs to an active portal account (see requestPasswordResetCode).
 */
export function ResetPasswordForm() {
  const [step, setStep] = useState<Step>("email")
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [resendIn, setResendIn] = useState(0)

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  async function sendCode(address: string): Promise<boolean> {
    setError(null)
    setNotice(null)
    const result = await guarded(requestPasswordResetCode)({ email: address })
    if (!result.ok) {
      setError(result.error)
      return false
    }
    setEmail(result.email)
    setResendIn(RESEND_AFTER_SECONDS)
    return true
  }

  if (step === "email") {
    return (
      <EmailStep
        error={error}
        onSubmit={async (address) => {
          if (await sendCode(address)) setStep("code")
        }}
      />
    )
  }

  if (step === "code") {
    return (
      <CodeStep
        email={email}
        error={error}
        notice={notice}
        resendIn={resendIn}
        onResend={async () => {
          if (await sendCode(email)) setNotice("A new code is on its way.")
        }}
        onChangeEmail={() => {
          setError(null)
          setNotice(null)
          setStep("email")
        }}
        onVerify={async (code) => {
          setError(null)
          setNotice(null)
          const supabase = createClient()
          const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "recovery" })
          if (error) {
            setError(
              isRateLimited(error)
                ? "Too many attempts. Wait a minute, then try again."
                : "That code isn't right or has expired. Check the latest email, or send a new code."
            )
            return
          }
          setStep("password")
        }}
      />
    )
  }

  if (step === "password") {
    return (
      <PasswordStep
        error={error}
        onSubmit={async (password) => {
          setError(null)
          const supabase = createClient()
          const { error } = await supabase.auth.updateUser({ password })
          if (error) {
            setError(
              /different from the old password/i.test(error.message)
                ? "Choose a password that's different from your current one."
                : "We couldn't save the new password. Try again, or start over and send a new code."
            )
            return
          }
          // Sign in again with the new password, so the change is confirmed end to end.
          await supabase.auth.signOut()
          setStep("done")
        }}
      />
    )
  }

  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center">
      <CheckCircle2 className="text-success size-8" aria-hidden />
      <p className="text-sm font-medium">Your password has been updated.</p>
      <p className="text-muted-foreground text-sm">Sign in with your new password.</p>
      <Button asChild className="mt-2 w-full">
        <Link href="/login">Go to sign in</Link>
      </Button>
    </div>
  )
}

function ErrorText({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
      {message}
    </p>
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
        <ErrorText message={error} />
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : "Send verification code"}
        </Button>
      </form>
    </Form>
  )
}

function CodeStep({
  email,
  error,
  notice,
  resendIn,
  onResend,
  onChangeEmail,
  onVerify,
}: {
  email: string
  error: string | null
  notice: string | null
  resendIn: number
  onResend: () => Promise<void>
  onChangeEmail: () => void
  onVerify: (code: string) => Promise<void>
}) {
  const [resending, setResending] = useState(false)
  const form = useForm<z.input<typeof resetCodeSchema>, unknown, z.output<typeof resetCodeSchema>>({
    resolver: zodResolver(resetCodeSchema),
    defaultValues: { code: "" },
  })
  const submitting = form.formState.isSubmitting
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((v) => onVerify(v.code))} className="grid gap-5">
        <p className="text-sm">
          We sent a verification code to <span className="font-medium break-all">{email}</span>. It expires in one hour.
        </p>
        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Verification code</FormLabel>
              <FormControl>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={12}
                  placeholder="123456"
                  className="text-center font-mono text-lg tracking-[0.4em]"
                  disabled={submitting}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <ErrorText message={error} />
        {notice ? <p className="text-muted-foreground text-sm">{notice}</p> : null}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : "Verify code"}
        </Button>
        <div className="flex items-center justify-between gap-3 text-sm">
          <button
            type="button"
            onClick={onChangeEmail}
            className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
          >
            Use a different email
          </button>
          <button
            type="button"
            disabled={resendIn > 0 || resending}
            onClick={async () => {
              setResending(true)
              await onResend()
              setResending(false)
            }}
            className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline disabled:no-underline disabled:opacity-60"
          >
            {resending ? "Sending…" : resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
          </button>
        </div>
      </form>
    </Form>
  )
}

function PasswordStep({ error, onSubmit }: { error: string | null; onSubmit: (password: string) => Promise<void> }) {
  const form = useForm<z.input<typeof resetNewPasswordSchema>, unknown, z.output<typeof resetNewPasswordSchema>>({
    resolver: zodResolver(resetNewPasswordSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  })
  const submitting = form.formState.isSubmitting
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((v) => onSubmit(v.newPassword))} className="grid gap-5">
        <p className="text-sm">Code verified. Choose a new password.</p>
        <FormField
          control={form.control}
          name="newPassword"
          render={({ field }) => (
            <FormItem>
              <FormLabel>New password</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="new-password" autoFocus disabled={submitting} {...field} />
              </FormControl>
              <FormDescription>6 to 30 characters.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="confirmPassword"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Confirm new password</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="new-password" disabled={submitting} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <ErrorText message={error} />
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : "Update password"}
        </Button>
      </form>
    </Form>
  )
}
