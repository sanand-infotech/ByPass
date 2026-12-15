import type { Metadata } from "next"
import { ReceiptText } from "lucide-react"

import { PaymentReportsView } from "@/components/payments/payment-reports-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { canEdit } from "@/lib/auth/permissions"
import {
  fetchAdjustments,
  fetchAuditLog,
  fetchDriverOptions,
  fetchPeriods,
  fetchRunItems,
} from "@/lib/data/payments"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Payment Reports" }

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

export default async function PaymentReportsPage({
  searchParams,
}: PageProps<"/payment-reports">) {
  const user = await requireFeature("pay")
  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const params = await searchParams
  const requestedId = Number(one(params.period)) || null
  const [periods, drivers] = await Promise.all([
    fetchPeriods({ orgId: user.orgId }),
    fetchDriverOptions(user.orgId),
  ])

  const selectedPeriod =
    (requestedId ? periods.find((p) => p.id === requestedId) : null) ??
    periods[0] ??
    null

  const [items, adjustments, auditLog] = selectedPeriod
    ? await Promise.all([
        fetchRunItems(user.orgId, selectedPeriod.id),
        fetchAdjustments(user.orgId, selectedPeriod.id),
        fetchAuditLog(selectedPeriod.id),
      ])
    : [[], [], []]

  return (
    <PageShell>
      <PageHeader
        icon={ReceiptText}
        eyebrow="Finance"
        title="Payment Reports"
        description={<>Review payroll breakdowns, post manual adjustments, approve periods, and record payouts.</>}
      />
      <PaymentReportsView
        periods={periods}
        selectedPeriod={selectedPeriod}
        items={items}
        adjustments={adjustments}
        auditLog={auditLog}
        drivers={drivers}
        canEdit={canEdit(user, "pay")}
      />
    </PageShell>
  )
}
