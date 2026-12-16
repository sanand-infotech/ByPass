import type { Metadata } from "next"
import { Upload } from "lucide-react"

import { ImportView } from "@/components/import/import-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch, canControlPassengers, canEdit } from "@/lib/auth/permissions"
import { hasMapServiceCredentials } from "@/lib/ola-maps/client"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Import Trips" }

export default async function ImportPage() {
  const user = await requireFeature("dispatch")

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  return (
    <PageShell>
      <PageHeader
        icon={Upload}
        eyebrow="Admin"
        title="Import Data"
        description={<>Bulk import trips and passengers from CSV with optional Ola Maps geocoding.</>}
      />

      <ImportView
        canImportTrips={canControlDispatch(user)}
        canImportPassengers={canControlPassengers(user)}
        canImportRevenue={canEdit(user, "billing")}
        olaConfigured={hasMapServiceCredentials()}
      />
    </PageShell>
  )
}
