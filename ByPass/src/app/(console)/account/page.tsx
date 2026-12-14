import type { Metadata } from "next"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Card, Field, Input, PageHeader } from "@/components/ui"
import { changePassword } from "./actions"

export const metadata: Metadata = { title: "My password" }

export default function AccountPage() {
  return (
    <div className="grid max-w-xl gap-6">
      <PageHeader title="My password" description="Change the password you use for the ByPass root console." />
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
          <div>
            <SubmitButton pendingLabel="Changing…">Change password</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </div>
  )
}
