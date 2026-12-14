"use client"

import { useActionState } from "react"
import { useFormStatus } from "react-dom"
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  AlreadySentNotice,
  StartedAtField,
  useAlreadySent,
  useMarkSentWhen,
} from "@/components/marketing/form-guard-client"
import { submitDemoRequest, type DemoRequestState } from "@/lib/actions/contact"
import { FLEET_SIZES, type DemoRequestField } from "@/lib/validations/contact"
import { cn } from "@/lib/utils"

const initialState: DemoRequestState = { status: "idle" }

function SubmitButton() {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" size="lg" className="group h-11 w-full rounded-xl text-base" disabled={pending}>
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" />
          Sending…
        </>
      ) : (
        <>
          Request a demo
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
        </>
      )}
    </Button>
  )
}

function Field({
  id,
  label,
  optional,
  error,
  className,
  children,
}: {
  id: DemoRequestField
  label: string
  optional?: boolean
  error?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={`demo-${id}`} className="text-sm">
        {label}
        {optional ? <span className="text-muted-foreground font-normal">(optional)</span> : null}
      </Label>
      {children}
      {error ? (
        <p id={`demo-${id}-error`} className="text-destructive text-xs font-medium">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function DemoRequestForm() {
  const [state, formAction] = useActionState(submitDemoRequest, initialState)
  const alreadySent = useAlreadySent("demo_request")
  useMarkSentWhen("demo_request", state.status === "success" || state.alreadySent === true)

  if (state.status !== "success" && (alreadySent || state.alreadySent)) {
    return (
      <AlreadySentNotice title="We already have your request">
        <p>
          A demo request was already sent from here, and our team will be in touch. There&apos;s no need to send
          it again. If something has changed, just reply to the confirmation email.
        </p>
      </AlreadySentNotice>
    )
  }

  if (state.status === "success") {
    return (
      <div role="status" className="flex flex-col items-center px-2 py-10 text-center">
        <span className="bg-success/15 text-success flex size-14 items-center justify-center rounded-full">
          <CheckCircle2 className="size-7" />
        </span>
        <h3 className="mt-5 text-xl font-bold">
          Thanks{state.name ? `, ${state.name.split(" ")[0]}` : ""}. We&apos;ve got your request.
        </h3>
        <p className="text-muted-foreground mt-2 max-w-sm text-sm leading-relaxed">
          Someone from our team will be in touch shortly to find a time that
          suits you. We&apos;ve also sent a confirmation to your inbox.
        </p>
      </div>
    )
  }

  const v = state.values
  const e = state.fieldErrors ?? {}
  const aria = (id: DemoRequestField) =>
    e[id] ? { "aria-invalid": true, "aria-describedby": `demo-${id}-error` } : {}

  return (
    <form action={formAction} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="name" label="Your name" error={e.name}>
          <Input id="demo-name" name="name" autoComplete="name" required defaultValue={v?.name} className="h-10" {...aria("name")} />
        </Field>
        <Field id="company" label="Company" error={e.company}>
          <Input id="demo-company" name="company" autoComplete="organization" required defaultValue={v?.company} className="h-10" {...aria("company")} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="email" label="Work email" error={e.email}>
          <Input id="demo-email" name="email" type="email" autoComplete="email" required defaultValue={v?.email} className="h-10" {...aria("email")} />
        </Field>
        <Field id="phone" label="Phone" optional error={e.phone}>
          <Input id="demo-phone" name="phone" type="tel" autoComplete="tel" defaultValue={v?.phone} className="h-10" {...aria("phone")} />
        </Field>
      </div>

      <Field id="fleetSize" label="Fleet size" optional error={e.fleetSize}>
        <select
          id="demo-fleetSize"
          name="fleetSize"
          defaultValue={v?.fleetSize ?? ""}
          className="border-input bg-background/70 focus-visible:border-ring focus-visible:ring-ring/35 dark:bg-input/25 h-10 w-full rounded-lg border px-3 text-sm shadow-2xs outline-none focus-visible:ring-3"
          {...aria("fleetSize")}
        >
          <option value="">Choose…</option>
          {FLEET_SIZES.map((s) => (
            <option key={s} value={s}>
              {s} vehicles
            </option>
          ))}
        </select>
      </Field>

      <Field id="message" label="What would you like to see?" optional error={e.message}>
        <Textarea
          id="demo-message"
          name="message"
          rows={4}
          maxLength={1500}
          defaultValue={v?.message}
          placeholder="Tell us about your trips, payers or anything you're stuck on today."
          {...aria("message")}
        />
      </Field>

      <StartedAtField />
      {/* Honeypot: hidden from people and screen readers, bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label htmlFor="demo-website">Website</label>
        <input id="demo-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      {state.status === "error" && state.message ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-lg px-3 py-2 text-sm">
          {state.message}
        </p>
      ) : null}

      <SubmitButton />
      <p className="text-muted-foreground text-center text-xs">
        We&apos;ll only use your details to reply to this request.
      </p>
    </form>
  )
}
