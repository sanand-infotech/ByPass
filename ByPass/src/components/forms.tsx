"use client"

import { useActionState, useRef, type ReactNode } from "react"
import { useFormStatus } from "react-dom"

import { Button, Notice } from "@/components/ui"
import { cn } from "@/lib/cn"
import type { FormState } from "@/app/(console)/org-actions"

type Action = (prev: FormState, f: FormData) => Promise<FormState>

/**
 * A form posting to a server action, with its result shown underneath: an error, a success line,
 * or a secret (a temporary password) shown once with a copy-friendly box.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnDone = false,
}: {
  action: Action
  children: ReactNode
  className?: string
  resetOnDone?: boolean
}) {
  const ref = useRef<HTMLFormElement>(null)
  const [state, run] = useActionState<FormState, FormData>(async (prev, f) => {
    const next = await action(prev, f)
    if (next.status === "done" && resetOnDone) ref.current?.reset()
    return next
  }, { status: "idle" })

  return (
    <form ref={ref} action={run} className={cn("grid gap-3", className)}>
      {children}
      {state.status === "error" ? <Notice tone="error">{state.error}</Notice> : null}
      {state.status === "done" ? <Notice tone="success">{state.message}</Notice> : null}
      {state.status === "done" && state.secret ? (
        <div className="grid gap-1 rounded-lg border border-line bg-canvas p-3 text-sm">
          <span className="text-xs text-muted">{state.secret.label}</span>
          <span className="font-mono text-base font-semibold select-all">{state.secret.value}</span>
          <span className="text-xs text-muted">Shown once. Share it privately.</span>
        </div>
      ) : null}
    </form>
  )
}

export function SubmitButton({
  children,
  pendingLabel = "Working…",
  variant = "primary",
  className,
  name,
  value,
}: {
  children: ReactNode
  pendingLabel?: string
  variant?: "primary" | "outline" | "ghost" | "danger"
  className?: string
  name?: string
  value?: string
}) {
  const { pending } = useFormStatus()
  return (
    <Button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      variant={variant}
      className={className}
    >
      {pending ? pendingLabel : children}
    </Button>
  )
}

export function PrintButton() {
  return (
    <Button type="button" variant="outline" onClick={() => window.print()}>
      Print / save as PDF
    </Button>
  )
}
