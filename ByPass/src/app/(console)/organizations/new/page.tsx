import type { Metadata } from "next"

import { Card, PageHeader } from "@/components/ui"
import { NewOrganizationForm } from "./new-organization-form"

export const metadata: Metadata = { title: "New organisation" }

export default function NewOrganizationPage() {
  return (
    <div className="grid max-w-2xl gap-6">
      <PageHeader
        title="New organisation"
        description="Creates the organisation and its owner's sign-in for the ByPass portal. The owner sets their own password at first sign-in."
      />
      <Card>
        <NewOrganizationForm />
      </Card>
    </div>
  )
}
