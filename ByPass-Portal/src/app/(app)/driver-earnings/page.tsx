import type { Metadata } from "next"
import { Wallet } from "lucide-react"

import { DriverEarningsView } from "@/components/payments/driver-earnings-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { serverToday } from "@/lib/data/dashboard"
import { resolveDateRange } from "@/lib/dates/range"
import { canEdit } from "@/lib/auth/permissions"
import {
  fetchDriverOptions,
  fetchOrgPayoutDisputes,
  fetchOrgRunItems,
} from "@/lib/data/payments"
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

  const [drivers, items, disputes] = await Promise.all([
    fetchDriverOptions(user.orgId),
    fetchOrgRunItems({ orgId: user.orgId, from, to, driverId }),
    fetchOrgPayoutDisputes(user.orgId),
  ])

  return (
    <PageShell>
      <PageHeader
        icon={Wallet}
        eyebrow="Finance"
        title="Driver Earnings"
        description={<>Inspect per-driver earnings ledgers, payout status, and driver payout disputes.</>}
      />
      <DriverEarningsView
        from={from}
        to={to}
        preset={preset}
        driverId={driverId}
        drivers={drivers}
        items={items}
        disputes={disputes}
        canEdit={canEdit(user, "pay")}
      />
    </PageShell>
  )
}
