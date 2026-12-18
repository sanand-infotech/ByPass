import type { Metadata } from "next"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Card, Field, Input, PageHeader } from "@/components/ui"
import { changePassword, resetMyAuthenticator } from "./actions"

export const metadata: Metadata = { title: "My password" }

function CodeField() {
  return (
    <Field label="Code from your authenticator app">
      <Input
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        placeholder="123456"
        className="font-mono tracking-[0.3em]"
        required
      />
    </Field>
  )
}

export default function AccountPage() {
  return (
    <div className="grid max-w-xl gap-6">
      <PageHeader title="My password" description="Change the password and two-step sign-in you use for the ByPass root console." />
      <Card>
        <ActionForm action={changePassword} resetOnDone>
          <Field label="Current password">
            <Input name="current" type="password" autoComplete="current-password" required />
          </Field>
          <Field label="New password" hint="At least 10 characters, with letters and a number.">
            <Input name="next" type="password" autoComplete="new-password" required minLength={10} />
          </Field>
          <Field label="New password again">
            <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} />
          </Field>
          <CodeField />
          <div>
            <SubmitButton pendingLabel="Changing…">Change password</SubmitButton>
          </div>
        </ActionForm>
      </Card>
      <Card className="grid gap-3">
        <div>
          <h2 className="font-semibold">Two-step sign-in</h2>
          <p className="mt-1 text-sm text-muted">
            On, and required for every platform admin. Moving to a new phone? Enter the current code from the old one: it is removed,
            then you scan a new QR code. Lost your phone? Ask the ByPass technical team to remove it in the Supabase dashboard.
          </p>
        </div>
        <ActionForm action={resetMyAuthenticator} resetOnDone>
          <CodeField />
          <div>
            <SubmitButton variant="outline" pendingLabel="Resetting…">
              Reset authenticator
            </SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </div>
  )
}
