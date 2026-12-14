import type { Metadata } from "next"
import { Landmark } from "lucide-react"

import { PaymentProfilesView } from "@/components/payments/payment-profiles-view"
import { SourceBillingProfiles } from "@/components/payments/source-billing-profiles"
import { requireFeature } from "@/lib/auth/require-feature"
import { canEdit, canView } from "@/lib/auth/permissions"
import { getSourceBillingOverview } from "@/lib/data/source-billing"
import { createClient } from "@/lib/supabase/server"
import {
  fetchDriverOptions,
  fetchProfiles,
  fetchVehicleOptions,
} from "@/lib/data/payments"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

import { getOrgMetrics } from "@/lib/data/org-metrics"

export const metadata: Metadata = { title: "Payment Profiles" }

export default async function PaymentProfilesPage() {
  const user = await requireFeature("pay", "billing")
  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const showPay = canView(user, "pay")
  const showBilling = canView(user, "billing")
  const orgId = user.orgId
  const [profiles, drivers, vehicles, metrics, sourceBilling] = await Promise.all([
    showPay ? fetchProfiles(orgId) : Promise.resolve([]),
    showPay ? fetchDriverOptions(orgId) : Promise.resolve([]),
    showPay ? fetchVehicleOptions(orgId) : Promise.resolve([]),
    getOrgMetrics(orgId),
    showBilling ? createClient().then((sb) => getSourceBillingOverview(sb, orgId)) : Promise.resolve(null),
  ])

  return (
    <PageShell>
      <PageHeader
        icon={Landmark}
        eyebrow="Finance"
        title="Payment Profiles"
        description={
          <>
            {showPay ? "How drivers are paid: a rate per distance or a share of trip revenue, by default, per driver or per vehicle." : null}
            {showPay && showBilling ? " " : null}
            {showBilling ? "What each contractor source is charged for its trips." : null}
          </>
        }
      />
      {sourceBilling ? (
        <SourceBillingProfiles
          rows={sourceBilling.rows}
          ready={sourceBilling.ready}
          canEdit={canEdit(user, "billing")}
          metrics={{ distanceUnit: metrics.distanceUnit, currency: metrics.currency }}
        />
      ) : null}
      {showPay && sourceBilling ? (
        <h2 className="mt-2 text-lg font-semibold tracking-tight">Driver pay profiles</h2>
      ) : null}
      {showPay ? <PaymentProfilesView
        profiles={profiles}
        drivers={drivers}
        vehicles={vehicles}
        canEdit={canEdit(user, "pay")}
        metrics={{ distanceUnit: metrics.distanceUnit, currency: metrics.currency, schemaReady: metrics.unitSupported }}
      /> : null}
    </PageShell>
  )
}
