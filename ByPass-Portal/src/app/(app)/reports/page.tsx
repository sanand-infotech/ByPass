import type { Metadata } from "next"
import { ReportsView } from "@/components/reports/reports-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { isBillKind } from "@/lib/billing/bill"
import { getBillData } from "@/lib/data/billing"
import { serverToday } from "@/lib/data/dashboard"
import { resolveDateRange } from "@/lib/dates/range"
import {
  getDriverSummaryReportData,
  getFundingSourceSummaryData,
  getLoginHistoryReportData,
  getPaymentReportData,
  getReportsFilterOptions,
  getRunsHistoryReportData,
  getTripReportData,
  type ReportTab,
} from "@/lib/data/reports"

export const metadata: Metadata = { title: "Reports Analysis" }

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

function parseTab(raw: string | undefined): ReportTab {
  if (
    raw === "trips" ||
    raw === "payments" ||
    raw === "login-history" ||
    raw === "runs" ||
    raw === "drivers" ||
    raw === "sources" ||
    raw === "billing"
  ) {
    return raw
  }
  return "trips"
}

export default async function ReportsPage({
  searchParams,
}: PageProps<"/reports">) {
  const user = await requireFeature("billing")
  if (!user.orgId) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground text-sm">
          Your account isn&apos;t linked to an organization.
        </p>
      </div>
    )
  }

  const params = await searchParams
  const { dateStr: today } = serverToday()
  const tab = parseTab(one(params.tab))
  // Month to date unless the URL names a period.
  const { from, to, preset } = resolveDateRange(params, today, {
    from: `${today.slice(0, 7)}-01`,
    to: today,
  })
  const driverId = Number(one(params.driver)) || undefined
  const passengerId = Number(one(params.passenger)) || undefined
  const fundingSourceId = Number(one(params.source)) || undefined
  const status = one(params.status) || undefined

  const options = await getReportsFilterOptions(user.orgId)
  const filters = { from, to, driverId, passengerId, fundingSourceId, status, timeZone: options.timeZone }

  const selectedDriverUserId = driverId
    ? options.drivers.find((d) => d.id === driverId)?.userId ?? null
    : null

  const billRaw = one(params.bill)
  const billKind = isBillKind(billRaw) ? billRaw : "source"
  const billPartyId =
    billKind === "source" ? fundingSourceId : billKind === "driver" ? driverId : passengerId

  const none = { rows: [], truncated: false }
  const [trips, payments, logins, runs, driverSummaryRows, sources, bill] =
    await Promise.all([
      tab === "trips" ? getTripReportData(user.orgId, filters, options) : Promise.resolve(none),
      tab === "payments" ? getPaymentReportData(user.orgId, filters, options.drivers) : Promise.resolve(none),
      tab === "login-history"
        ? getLoginHistoryReportData(user.orgId, filters, selectedDriverUserId)
        : Promise.resolve(none),
      tab === "runs" ? getRunsHistoryReportData(user.orgId, filters, options.drivers) : Promise.resolve(none),
      tab === "drivers"
        ? getDriverSummaryReportData(user.orgId, filters, options.drivers)
        : Promise.resolve([]),
      tab === "sources" ? getFundingSourceSummaryData(user.orgId, filters, options.fundingSources) : Promise.resolve(none),
      tab === "billing" && billPartyId
        ? getBillData(user.orgId, billKind, billPartyId, { from, to }, options)
        : Promise.resolve(null),
    ])

  return (
    <ReportsView
      tab={tab}
      from={from}
      to={to}
      preset={preset}
      today={today}
      orgName={user.org?.name ?? "Your organization"}
      billKind={billKind}
      bill={bill}
      driverId={driverId}
      passengerId={passengerId}
      fundingSourceId={fundingSourceId}
      status={status}
      drivers={options.drivers}
      passengers={options.passengers}
      fundingSources={options.fundingSources}
      trips={trips}
      payments={payments}
      logins={logins}
      runs={runs}
      driverSummaryRows={driverSummaryRows}
      sources={sources}
      timeZone={options.timeZone}
    />
  )
}
