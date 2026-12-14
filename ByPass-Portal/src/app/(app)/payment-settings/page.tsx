import type { Metadata } from "next"
import { SlidersHorizontal } from "lucide-react"

import { PaymentSettingsView } from "@/components/payments/payment-settings-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { canEdit } from "@/lib/auth/permissions"
import { fetchProfiles, fetchSettings } from "@/lib/data/payments"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Payment Settings" }

export default async function PaymentSettingsPage() {
  const user = await requireFeature("pay")
  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const [settings, profiles] = await Promise.all([
    fetchSettings(user.orgId),
    fetchProfiles(user.orgId),
  ])

  return (
    <PageShell>
      <PageHeader
        icon={SlidersHorizontal}
        eyebrow="Finance"
        title="Payment Settings"
        description={<>Organization currency, payroll cycle cadence, and automation defaults.</>}
      />
      <PaymentSettingsView
        initialSettings={settings}
        profiles={profiles}
        canEdit={canEdit(user, "pay")}
      />
    </PageShell>
  )
}
