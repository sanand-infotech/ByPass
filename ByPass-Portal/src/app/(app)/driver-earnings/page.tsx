import type { Metadata } from "next"
import { Wallet } from "lucide-react"

import { DriverEarningsView } from "@/components/payments/driver-earnings-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { serverToday } from "@/lib/data/dashboard"
import { resolveDateRange } from "@/lib/dates/range"
import { canEdit, canView } from "@/lib/auth/permissions"
import { fetchDriverOptions, fetchOrgPayoutDisputes } from "@/lib/data/payments"
import { fetchTripLedger } from "@/lib/data/earnings-ledger"
import { getOrgMetrics } from "@/lib/data/org-metrics"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Driver Earnings" }

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

export default async function DriverEarningsPage({
  searchParams,
}: PageProps<"/driver-earnings">) {
  const user = await requireFeature("pay")
  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const params = await searchParams
  const { dateStr: today } = serverToday()
  // Month to date unless the URL names a period (Home links use ?range=).
  const { from, to, preset } = resolveDateRange(params, today, {
    from: `${today.slice(0, 7)}-01`,
    to: today,
  })
  const driverId = Number(one(params.driver)) || undefined

  const [drivers, ledger, disputes, metrics] = await Promise.all([
    fetchDriverOptions(user.orgId),
    fetchTripLedger({ orgId: user.orgId, from, to, driverId, includeTripPayment: canView(user, "billing") }),
    fetchOrgPayoutDisputes(user.orgId),
    getOrgMetrics(user.orgId),
  ])

  return (
    <PageShell>
      <PageHeader
        icon={Wallet}
        eyebrow="Finance"
        title="Driver Earnings"
        description={<>Every finished trip with the pay the app calculated: check the route, add bonuses, approve, and download to Excel.</>}
      />
      <DriverEarningsView
        from={from}
        to={to}
        preset={preset}
        driverId={driverId}
        drivers={drivers}
        ledger={ledger}
        disputes={disputes}
        canEdit={canEdit(user, "pay")}
        showTripPayment={canView(user, "billing")}
        distanceUnit={metrics.distanceUnit}
      />
    </PageShell>
  )
}
