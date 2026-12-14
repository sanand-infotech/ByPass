import type { Metadata } from "next"
import { Banknote } from "lucide-react"

import { PaymentRunView } from "@/components/payments/payment-run-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { canEdit } from "@/lib/auth/permissions"
import {
  fetchPeriods,
  fetchProfiles,
  fetchSettings,
} from "@/lib/data/payments"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Payment Run" }

export default async function PaymentRunPage() {
  const user = await requireFeature("pay")
  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const [settings, periods, profiles] = await Promise.all([
    fetchSettings(user.orgId),
    fetchPeriods({ orgId: user.orgId }),
    fetchProfiles(user.orgId),
  ])

  return (
    <PageShell>
      <PageHeader
        icon={Banknote}
        eyebrow="Finance"
        title="Payment Run"
        description={<>Calculate and generate driver pay periods from completed and payable trips.</>}
      />
      <PaymentRunView
        settings={settings}
        periods={periods}
        profileCount={profiles.length}
        canEdit={canEdit(user, "pay")}
      />
    </PageShell>
  )
}
