"use client"

import { useActionState } from "react"

import { Button, ButtonLink, Field, Input, Notice, Select } from "@/components/ui"
import { createOrganization, type CreateOrgState } from "../../actions"

export function NewOrganizationForm() {
  const [state, action, pending] = useActionState<CreateOrgState, FormData>(createOrganization, { status: "idle" })

  if (state.status === "done") {
    return (
      <div className="grid gap-4">
        <Notice tone="success">{state.orgName} is ready.</Notice>
        <div className="grid gap-1 rounded-xl border border-line bg-canvas p-4 text-sm">
          <p className="font-semibold">Owner sign-in for the ByPass portal</p>
          <p>Email: <span className="font-mono">{state.ownerEmail}</span></p>
          <p>Temporary password: <span className="font-mono select-all">{state.temporaryPassword}</span></p>
          <p className="mt-1 text-xs text-muted">
            Shown only once. Share it privately; the owner must choose a new password when they first sign in.
          </p>
        </div>
        <div className="flex gap-2">
          <ButtonLink href="/organizations">Done</ButtonLink>
          <Button type="button" variant="outline" onClick={() => location.reload()}>Create another</Button>
        </div>
      </div>
    )
  }

  return (
    <form action={action} className="grid gap-4">
      {state.status === "error" ? <Notice tone="error">{state.error}</Notice> : null}
      <Field label="Organisation name">
        <Input name="name" required minLength={2} maxLength={120} placeholder="e.g. Demo Transport Pvt Ltd" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Service model" hint="Managed: Sanand runs their transport. Portal only: they run it in the portal.">
          <Select name="serviceModel" defaultValue="portal_only">
            <option value="portal_only">Portal only</option>
            <option value="managed">Managed by Sanand</option>
          </Select>
        </Field>
        <Field label="City">
          <Input name="city" maxLength={80} placeholder="e.g. Pune" />
        </Field>
      </div>
      <Field label="Time zone" hint="Leave as is for India.">
        <Input name="timeZone" defaultValue="Asia/Kolkata" maxLength={64} />
      </Field>
      <fieldset className="grid gap-4 rounded-xl border border-line p-4">
        <legend className="px-1 text-sm font-semibold">Owner</legend>
        <Field label="Full name">
          <Input name="ownerName" required maxLength={120} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" hint="They sign in to the ByPass portal with this.">
            <Input name="ownerEmail" type="email" required />
          </Field>
          <Field label="Mobile">
            <Input name="ownerMobile" type="tel" maxLength={20} placeholder="+91" />
          </Field>
        </div>
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create organisation"}</Button>
      </div>
    </form>
  )
}
