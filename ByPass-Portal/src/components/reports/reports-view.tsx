"use client"

import { useCallback, useMemo, useState, useSyncExternalStore } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  Car,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  KeyRound,
  NotebookPen,
  Printer,
  Receipt,
  RefreshCw,
  Users,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type {
  DriverReportSummaryRow,
  FundingSourceSummaryRow,
  Limited,
  LoginHistoryReportRow,
  PaymentReportRow,
  ReportDriverOption,
  ReportOption,
  ReportTab,
  RunsHistoryReportRow,
  TripReportRow,
} from "@/lib/data/reports"
import { PageHeader, PageShell } from "@/components/shared/page-header"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { BillingView } from "@/components/reports/billing-view"
import { downloadReportCsv, ReportPrint, type ReportTable } from "@/components/reports/report-print"
import type { BillKind } from "@/lib/billing/bill"
import type { BillData } from "@/lib/data/billing"
import { formatRange, type RangePreset } from "@/lib/dates/range"
import { zoneClock, zoneStamp } from "@/lib/dates/zone"
import { formatTimeOrWillCall, TRIP_STATUS_LABEL, tripStatusVariant } from "@/lib/format/trip-display"
import { dailyRuns, hoursText } from "@/lib/reports/runs"
import type { ReportLeg } from "@/lib/reports/trip-legs"

type ReportsViewProps = {
  tab: ReportTab
  from: string
  to: string
  preset: RangePreset
  today: string
  orgName: string
  billKind: BillKind
  bill: BillData | null
  driverId?: number
  passengerId?: number
  fundingSourceId?: number
  status?: string
  drivers: ReportDriverOption[]
  passengers: ReportOption[]
  fundingSources: ReportOption[]
  trips: Limited<TripReportRow>
  payments: Limited<PaymentReportRow>
  logins: Limited<LoginHistoryReportRow>
  runs: Limited<RunsHistoryReportRow>
  driverSummaryRows: DriverReportSummaryRow[]
  sources: Limited<FundingSourceSummaryRow>
  /** The org's IANA zone: actual times, log-ins and pull events are shown in it. */
  timeZone: string
}

const TABS: Array<{ id: ReportTab; label: string; icon: typeof FileSpreadsheet }> = [
  { id: "trips", label: "Trip Report", icon: Car },
  { id: "payments", label: "Payment Report", icon: CreditCard },
  { id: "login-history", label: "Login History", icon: KeyRound },
  { id: "runs", label: "Runs History", icon: Activity },
  { id: "drivers", label: "Drivers Report", icon: Users },
  { id: "sources", label: "Funding Sources", icon: Building2 },
  { id: "billing", label: "Billing", icon: Receipt },
]

const TAB_TITLE: Record<Exclude<ReportTab, "billing">, string> = {
  trips: "Trip Report",
  payments: "Driver Payment Report",
  "login-history": "Login History",
  runs: "Daily Runs",
  drivers: "Drivers Report",
  sources: "Funding Source Summary",
}

// Times are formatted after mount, so ICU differences between server and
// browser can never cause a hydration mismatch.
const subscribe = () => () => {}
function useMounted() {
  return useSyncExternalStore(subscribe, () => true, () => false)
}

function formatMoney(amount: number, currency = "USD") {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount)
  } catch {
    return `$${amount.toFixed(2)}`
  }
}

const fixed2 = (n: number) => n.toFixed(2)
const sum = <T,>(rows: T[], pick: (r: T) => number) => Math.round(rows.reduce((s, r) => s + pick(r), 0) * 100) / 100
const legLabel = (l: ReportLeg) => (l.kind === "return" ? "Return" : "Outbound")

export function ReportsView({
  tab,
  from,
  to,
  preset,
  today,
  orgName,
  billKind,
  bill,
  driverId,
  passengerId,
  fundingSourceId,
  status,
  drivers,
  passengers,
  fundingSources,
  trips,
  payments,
  logins,
  runs,
  driverSummaryRows,
  sources,
  timeZone,
}: ReportsViewProps) {
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const mounted = useMounted()
  const [printing, setPrinting] = useState(false)
  const stopPrinting = useCallback(() => setPrinting(false), [])

  /** Applies a filter straight away, keeping the period and the other filters. */
  function navigate(next: { tab?: ReportTab; driver?: string; passenger?: string; source?: string; status?: string }) {
    const params = new URLSearchParams(searchParams.toString())
    if (next.tab) {
      params.set("tab", next.tab)
      params.delete("bill")
    }
    for (const key of ["driver", "passenger", "source", "status"] as const) {
      const value = next[key]
      if (value === undefined) continue
      if (value === "all") params.delete(key)
      else params.set(key, value)
    }
    router.push(`${pathname}?${params.toString()}`)
  }

  const driverFilter = driverId ? String(driverId) : "all"
  const passengerFilter = passengerId ? String(passengerId) : "all"
  const sourceFilter = fundingSourceId ? String(fundingSourceId) : "all"
  const statusFilter = status || "all"

  const clock = useCallback(
    (iso: string | null | undefined) =>
      iso && mounted ? zoneClock(iso, timeZone) : iso ? "…" : "—",
    [mounted, timeZone]
  )
  const stamp = useCallback(
    (ts: string | null | undefined) => {
      if (!ts) return "—"
      if (!mounted) return "…"
      return zoneStamp(ts, timeZone)
    },
    [mounted, timeZone]
  )
  const signatureText = useCallback(
    (l: ReportLeg) => (l.signature ? "Signed" : l.verifiedAt ? `E-verified ${clock(l.verifiedAt)}` : "—"),
    [clock]
  )

  const driverName = useMemo(() => new Map(drivers.map((d) => [d.id, d.name])), [drivers])
  const runList = useMemo(
    () =>
      dailyRuns(
        runs.rows.map((r) => ({
          driverId: r.driverId,
          type: r.pullType,
          time: r.time,
          odometer: r.odometerReading === "—" ? null : r.odometerReading,
          vehicle: r.vehicleName === "—" ? null : r.vehicleName,
        })),
        timeZone
      ).reverse(),
    [runs.rows, timeZone]
  )

  const table: ReportTable | null = useMemo(() => {
    const suffix = `${from}_to_${to}`
    if (tab === "trips") {
      const legs = trips.rows.flatMap((t) => t.legs.map((l) => ({ t, l })))
      return {
        title: TAB_TITLE.trips,
        fileName: `trip-report-${suffix}`,
        columns: ["Trip #", "Leg", "Date", "Pickup", "Appt", "Passenger", "Driver", "Funding source", "Space", "From", "To", "Miles", "Covered", "Actual pickup", "Arrival", "Signature", "Status"],
        numeric: [11, 12],
        rows: legs.map(({ t, l }) => [
          t.tripNumber,
          legLabel(l),
          l.date ?? "",
          formatTimeOrWillCall(l.pickupTime),
          l.appointmentTime ? formatTimeOrWillCall(l.appointmentTime) : "",
          t.passengerName ?? "",
          t.driverName ?? "Unassigned",
          t.fundingSourceName ?? "",
          t.spaceType?.toUpperCase() ?? "",
          l.from,
          l.to,
          fixed2(l.miles),
          fixed2(l.milesCovered),
          clock(l.actualPickup),
          clock(l.actualDropoff),
          signatureText(l),
          t.status ? TRIP_STATUS_LABEL[t.status] : "",
        ]),
        summary: [
          { label: "Trips", value: String(trips.rows.length) },
          { label: "Legs", value: String(legs.length) },
          { label: "Completed", value: String(trips.rows.filter((t) => t.status === "completed").length) },
          { label: "Cancelled", value: String(trips.rows.filter((t) => t.status === "cancelled").length) },
          { label: "Miles covered", value: sum(legs, ({ l }) => l.milesCovered).toFixed(1) },
          { label: "Signed legs", value: `${legs.filter(({ l }) => l.signature || l.verifiedAt).length} of ${legs.length}` },
        ],
        totals: ["Total", "", "", "", "", "", "", "", "", "", "", fixed2(sum(legs, ({ l }) => l.miles)), fixed2(sum(legs, ({ l }) => l.milesCovered)), "", "", "", ""],
      }
    }
    if (tab === "payments") {
      const rows = payments.rows
      const net = sum(rows, (r) => r.netAmount)
      const paid = sum(rows, (r) => (r.isPaid ? r.paidAmount : 0))
      return {
        title: TAB_TITLE.payments,
        fileName: `payment-report-${suffix}`,
        columns: ["Date", "Trip #", "Driver", "Profile", "Distance", "Base", "Distance pay", "Surcharges", "Gross", "Adjustments", "Deductions", "Net", "Paid", "Status"],
        numeric: [4, 5, 6, 7, 8, 9, 10, 11, 12],
        rows: rows.map((r) => [
          r.tripDate,
          r.tripNumber,
          r.driverName,
          r.profileName ?? "",
          `${r.distanceBilled.toFixed(1)} ${r.distanceUnit}`,
          fixed2(r.baseAmount),
          fixed2(r.distanceAmount),
          fixed2(r.surchargeAmount),
          fixed2(r.grossAmount),
          fixed2(r.adjustmentAmount),
          fixed2(r.deductionAmount),
          fixed2(r.netAmount),
          r.isPaid ? fixed2(r.paidAmount) : "",
          r.isPaid ? "Paid" : "Pending*",
        ]),
        summary: [
          { label: "Trips", value: String(new Set(rows.map((r) => r.tripId)).size) },
          { label: "Drivers", value: String(new Set(rows.map((r) => r.driverName)).size) },
          { label: "Miles", value: sum(rows, (r) => r.distanceBilled).toFixed(1) },
          { label: "Gross", value: formatMoney(sum(rows, (r) => r.grossAmount)) },
          { label: "Net", value: formatMoney(net) },
          { label: "Paid", value: formatMoney(paid) },
          { label: "Outstanding", value: formatMoney(Math.round((net - paid) * 100) / 100) },
        ],
        totals: [
          "Total", "", "", "", `${sum(rows, (r) => r.distanceBilled).toFixed(1)}`,
          fixed2(sum(rows, (r) => r.baseAmount)), fixed2(sum(rows, (r) => r.distanceAmount)), fixed2(sum(rows, (r) => r.surchargeAmount)),
          fixed2(sum(rows, (r) => r.grossAmount)), fixed2(sum(rows, (r) => r.adjustmentAmount)), fixed2(sum(rows, (r) => r.deductionAmount)),
          fixed2(net), fixed2(paid), "",
        ],
        footnote: "* not yet paid. Amounts in USD.",
      }
    }
    if (tab === "login-history") {
      return {
        title: TAB_TITLE["login-history"],
        fileName: `login-history-${suffix}`,
        columns: ["User", "Role", "Email", "Mobile", "Signed in", "IP address", "Location"],
        rows: logins.rows.map((r) => [r.userName, r.userType, r.email, r.mobile, stamp(r.loginAt), r.ipAddress, r.location]),
        summary: [
          { label: "Sign-ins", value: String(logins.rows.length) },
          { label: "People", value: String(new Set(logins.rows.map((r) => r.email)).size) },
        ],
      }
    }
    if (tab === "runs") {
      const totalMinutes = sum(runList, (r) => r.minutes ?? 0)
      return {
        title: TAB_TITLE.runs,
        fileName: `daily-runs-${suffix}`,
        columns: ["Date", "Driver", "Vehicle", "Pull out", "Pull in", "Odometer begin", "Odometer end", "Odometer miles", "Hours"],
        numeric: [5, 6, 7, 8],
        rows: runList.map((r) => [
          r.date,
          driverName.get(r.driverId) ?? `Driver #${r.driverId}`,
          r.vehicle ?? "—",
          r.pullOut ? stamp(r.pullOut) : "No pull-out",
          r.pullIn ? stamp(r.pullIn) : "Still out",
          r.odometerBegin ?? "",
          r.odometerEnd ?? "",
          r.odometerMiles ?? "",
          hoursText(r.minutes),
        ]),
        summary: [
          { label: "Runs", value: String(runList.length) },
          { label: "Odometer miles", value: sum(runList, (r) => r.odometerMiles ?? 0).toFixed(1) },
          { label: "Hours", value: hoursText(totalMinutes) },
        ],
        totals: ["Total", "", "", "", "", "", "", sum(runList, (r) => r.odometerMiles ?? 0).toFixed(1), hoursText(totalMinutes)],
        footnote: "A run is a pull-out and the driver's next pull-in. Odometer miles are blank when a reading is missing or lower than the one before.",
      }
    }
    if (tab === "drivers") {
      const rows = driverSummaryRows
      const pct = (r: DriverReportSummaryRow) => (r.odometerMiles > 0 ? `${Math.round((r.billableMiles / r.odometerMiles) * 100)}%` : "—")
      return {
        title: TAB_TITLE.drivers,
        fileName: `drivers-report-${suffix}`,
        columns: [
          "Driver", "Trips", "Completed", "Cancelled", "No-shows", "Completion", "On time", "Late pickups",
          "AMB", "WCH", "STR", "BRK", "Billable mi", "Odometer mi", "Billable %", "Hours", "Est. revenue", "Net earnings", "Paid",
        ],
        numeric: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
        rows: rows.map((r) => [
          r.driverName,
          r.totalTrips,
          r.completedTrips,
          r.cancelledTrips,
          r.noShowTrips,
          r.totalTrips - r.cancelledTrips - r.noShowTrips > 0 ? `${r.completionPercent}%` : "—",
          r.onTimePercent == null ? "—" : `${r.onTimePercent}%`,
          r.latePickups,
          r.spaceCounts.amb,
          r.spaceCounts.wch,
          r.spaceCounts.str,
          r.spaceCounts.brk,
          r.billableMiles.toFixed(1),
          r.odometerMiles.toFixed(1),
          pct(r),
          hoursText(r.runMinutes),
          fixed2(r.estRevenue),
          fixed2(r.netEarnings),
          fixed2(r.paidEarnings),
        ]),
        totals: [
          "Total", sum(rows, (r) => r.totalTrips), sum(rows, (r) => r.completedTrips), sum(rows, (r) => r.cancelledTrips), sum(rows, (r) => r.noShowTrips),
          "", "", sum(rows, (r) => r.latePickups),
          sum(rows, (r) => r.spaceCounts.amb), sum(rows, (r) => r.spaceCounts.wch), sum(rows, (r) => r.spaceCounts.str), sum(rows, (r) => r.spaceCounts.brk),
          sum(rows, (r) => r.billableMiles).toFixed(1), sum(rows, (r) => r.odometerMiles).toFixed(1), "", hoursText(sum(rows, (r) => r.runMinutes)),
          fixed2(sum(rows, (r) => r.estRevenue)), fixed2(sum(rows, (r) => r.netEarnings)), fixed2(sum(rows, (r) => r.paidEarnings)),
        ],
        footnote: "Billable % = billable miles of completed trips ÷ odometer miles from pull-out/pull-in readings. Hours run from pull-out to pull-in.",
      }
    }
    if (tab === "sources") {
      const rows = sources.rows
      return {
        title: TAB_TITLE.sources,
        fileName: `funding-sources-${suffix}`,
        columns: ["Funding source", "Trips", "Completed", "Cancelled", "No-shows", "Billable mi", "Est. revenue", "Billed trips", "To bill"],
        numeric: [1, 2, 3, 4, 5, 6, 7, 8],
        rows: rows.map((r) => [r.name, r.trips, r.completed, r.cancelled, r.noShows, r.billableMiles.toFixed(1), fixed2(r.estRevenue), r.billed, fixed2(r.unbilledRevenue)]),
        totals: [
          "Total", sum(rows, (r) => r.trips), sum(rows, (r) => r.completed), sum(rows, (r) => r.cancelled), sum(rows, (r) => r.noShows),
          sum(rows, (r) => r.billableMiles).toFixed(1), fixed2(sum(rows, (r) => r.estRevenue)), sum(rows, (r) => r.billed), fixed2(sum(rows, (r) => r.unbilledRevenue)),
        ],
        footnote:
          "Trips excludes cancellations. Revenue is estimated for completed trips from each trip's charges, else the source's rate card, else your default rates. To bill = completed trips not yet marked billed.",
      }
    }
    return null
  }, [tab, from, to, trips.rows, payments.rows, logins.rows, runList, driverSummaryRows, sources.rows, clock, stamp, signatureText, driverName])

  const truncated =
    (tab === "trips" && trips.truncated) ||
    (tab === "payments" && payments.truncated) ||
    (tab === "login-history" && logins.truncated) ||
    (tab === "runs" && runs.truncated) ||
    (tab === "sources" && sources.truncated)

  const filterLabels = [
    driverId ? `Driver: ${driverName.get(driverId) ?? driverId}` : null,
    tab === "trips" && passengerId ? `Passenger: ${passengers.find((p) => p.id === passengerId)?.name ?? passengerId}` : null,
    (tab === "trips" || tab === "sources") && fundingSourceId
      ? `Funding source: ${fundingSources.find((s) => s.id === fundingSourceId)?.name ?? fundingSourceId}`
      : null,
    tab === "trips" && status ? `Status: ${TRIP_STATUS_LABEL[status as keyof typeof TRIP_STATUS_LABEL] ?? status}` : null,
  ].filter((x): x is string => !!x)

  const driverLogParams = new URLSearchParams({ from, to })
  if (driverId) driverLogParams.set("driver", String(driverId))
  if (passengerId) driverLogParams.set("passenger", String(passengerId))
  if (fundingSourceId) driverLogParams.set("source", String(fundingSourceId))
  const driverLogHref = `/print/driver-log?${driverLogParams.toString()}`

  function exportRunEvents() {
    downloadReportCsv({
      title: "Pull-out / pull-in events",
      fileName: `runs-events-${from}_to_${to}`,
      columns: ["Driver", "Email", "Vehicle", "Event", "Time", "Odometer"],
      rows: runs.rows.map((r) => [r.driverName, r.driverEmail, r.vehicleName, r.pullType, stamp(r.time), r.odometerReading]),
    })
  }

  const tripLegs = trips.rows.flatMap((t) => t.legs)
  const tripStats = {
    total: trips.rows.length,
    completed: trips.rows.filter((r) => r.status === "completed").length,
    cancelled: trips.rows.filter((r) => r.status === "cancelled").length,
    miles: tripLegs.reduce((s, l) => s + (l.milesCovered || l.miles), 0),
  }

  return (
    <PageShell>
      <PageHeader
        icon={BarChart3}
        eyebrow="Reports"
        title="Reports Analysis"
        description={<>Analyze trips, driver payouts, vehicle runs and sign-in history, and bill funding sources, drivers and passengers.</>}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button variant="outline" size="sm" onClick={() => router.refresh()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Refresh
            </Button>
            {table ? (
              <>
                <Button variant="outline" size="sm" onClick={() => downloadReportCsv(table)}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  CSV
                </Button>
                <Button size="sm" onClick={() => setPrinting(true)} disabled={!mounted}>
                  <Printer className="mr-1.5 h-3.5 w-3.5" />
                  PDF
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      {printing && table ? (
        <ReportPrint table={table} orgName={orgName} period={formatRange(from, to)} filters={filterLabels} onDone={stopPrinting} />
      ) : null}

      {/* Tabs */}
      <div className="surface-elevated bg-muted/60 inline-flex w-fit flex-wrap gap-1 rounded-2xl border border-border/70 p-1">
        {TABS.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <Button key={t.id} variant={active ? "default" : "ghost"} size="sm" className="rounded-xl" onClick={() => navigate({ tab: t.id })}>
              <Icon className="mr-1.5 h-3.5 w-3.5" />
              {t.label}
            </Button>
          )
        })}
      </div>

      {tab === "billing" ? (
        <BillingView
          kind={billKind}
          partyId={billKind === "source" ? fundingSourceId : billKind === "driver" ? driverId : passengerId}
          from={from}
          to={to}
          preset={preset}
          today={today}
          orgName={orgName}
          drivers={drivers}
          passengers={passengers}
          fundingSources={fundingSources}
          data={bill}
        />
      ) : null}

      {/* Filters */}
      {tab !== "billing" ? (
        <Card>
          <CardContent className="flex flex-wrap items-end gap-3 pt-4">
            <div className="flex flex-col gap-1">
              <label className="text-muted-foreground text-xs font-medium">Period</label>
              <DateRangeFilter from={from} to={to} preset={preset} />
            </div>

            <FilterSelect label="Driver" value={driverFilter} all="All drivers" width="w-48" items={drivers} onChange={(v) => navigate({ driver: v })} />

            {tab === "trips" ? (
              <FilterSelect label="Passenger" value={passengerFilter} all="All passengers" width="w-44" items={passengers} onChange={(v) => navigate({ passenger: v })} />
            ) : null}
            {tab === "trips" || tab === "sources" ? (
              <FilterSelect label="Funding Source" value={sourceFilter} all="All sources" width="w-44" items={fundingSources} onChange={(v) => navigate({ source: v })} />
            ) : null}
            {tab === "trips" ? (
              <div className="flex flex-col gap-1">
                <label className="text-muted-foreground text-xs font-medium">Status</label>
                <Select value={statusFilter} onValueChange={(v) => navigate({ status: v })}>
                  <SelectTrigger className="w-40">
                    <SelectValue placeholder="All statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    {Object.entries(TRIP_STATUS_LABEL).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {tab === "trips" ? (
              <Button asChild variant="outline" size="sm" className="ml-auto">
                <a href={driverLogHref} target="_blank" rel="noopener">
                  <NotebookPen className="mr-1.5 h-3.5 w-3.5" />
                  Driver log PDF
                </a>
              </Button>
            ) : null}
            {tab === "runs" ? (
              <Button variant="outline" size="sm" className="ml-auto" onClick={exportRunEvents} disabled={runs.rows.length === 0}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Events CSV
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {truncated ? (
        <p role="status" className="border-warning/40 bg-warning/10 flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
          <AlertTriangle className="text-warning size-4 shrink-0" aria-hidden />
          This report holds the first 5,000 rows only. Narrow the period or the filters to see the rest.
        </p>
      ) : null}

      {tab === "trips" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total Trips" value={tripStats.total} />
            <Stat label="Completed" value={tripStats.completed} className="text-success" />
            <Stat label="Cancelled / No Show" value={tripStats.cancelled} className="text-warning" />
            <Stat label="Total Miles" value={`${tripStats.miles.toFixed(1)} mi`} />
          </div>
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Trip #</TableHead>
                    <TableHead>Date & pickup</TableHead>
                    <TableHead>Passenger</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>Route</TableHead>
                    <TableHead className="text-right">Miles</TableHead>
                    <TableHead>Actual</TableHead>
                    <TableHead>Signature</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {trips.rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-muted-foreground h-24 text-center">
                        No trips match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    trips.rows.flatMap((r) =>
                      r.legs.map((l, i) => (
                        <TableRow key={`${r.id}-${l.kind}`}>
                          <TableCell className="align-top">
                            {i === 0 ? <div className="font-mono text-xs font-semibold">{r.tripNumber}</div> : null}
                            <div className="mt-1 flex flex-wrap gap-1">
                              {r.legs.length > 1 ? (
                                <Badge variant="outline" className="text-[10px]">
                                  {legLabel(l)}
                                </Badge>
                              ) : null}
                              {i === 0 && r.status ? (
                                <Badge variant={tripStatusVariant(r.status)} className="text-[10px]">
                                  {TRIP_STATUS_LABEL[r.status]}
                                </Badge>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="max-w-36 align-top text-xs whitespace-normal">
                            <div>{l.date ?? "—"}</div>
                            <div className="text-muted-foreground">
                              {formatTimeOrWillCall(l.pickupTime)}
                              {l.appointmentTime ? ` · appt ${formatTimeOrWillCall(l.appointmentTime)}` : ""}
                            </div>
                          </TableCell>
                          <TableCell className="align-top">{i === 0 ? (r.passengerName ?? "—") : ""}</TableCell>
                          <TableCell className="align-top">
                            {i === 0 ? (
                              <>
                                <div>{r.driverName ?? "Unassigned"}</div>
                                {r.fundingSourceName ? <div className="text-muted-foreground text-xs">{r.fundingSourceName}</div> : null}
                              </>
                            ) : null}
                          </TableCell>
                          <TableCell className="align-top text-xs">
                            <div className="max-w-48 truncate" title={l.from}>
                              {l.from}
                            </div>
                            <div className="text-muted-foreground max-w-48 truncate" title={l.to}>
                              → {l.to}
                            </div>
                          </TableCell>
                          <TableCell className="text-right align-top text-xs tabular-nums">{(l.milesCovered || l.miles).toFixed(1)}</TableCell>
                          <TableCell className="align-top text-xs whitespace-nowrap">
                            {l.actualPickup || l.actualDropoff ? (
                              <>
                                <div>{clock(l.actualPickup)}</div>
                                <div className="text-muted-foreground">→ {clock(l.actualDropoff)}</div>
                              </>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="max-w-28 align-top text-xs whitespace-normal">{signatureText(l)}</TableCell>
                        </TableRow>
                      ))
                    )
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : null}

      {tab === "payments" && table ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Run Items" value={payments.rows.length} />
            <Stat label="Gross Pay" value={formatMoney(sum(payments.rows, (r) => r.grossAmount))} />
            <Stat label="Net Pay" value={formatMoney(sum(payments.rows, (r) => r.netAmount))} />
            <Stat label="Paid" value={formatMoney(sum(payments.rows, (r) => (r.isPaid ? r.paidAmount : 0)))} className="text-success" />
          </div>
          <TableCard table={table} hide={[5, 6, 7, 9, 10]} empty="No payment run items found for this date range." />
        </>
      ) : null}

      {tab === "login-history" && table ? <TableCard table={table} empty="No login events found for this period." /> : null}

      {tab === "runs" && table ? (
        <>
          <SummaryStrip table={table} />
          <TableCard table={table} empty="No pull-in/pull-out events recorded in this range." />
        </>
      ) : null}

      {tab === "drivers" && table ? <TableCard table={table} hide={[2, 3, 7, 8, 9, 10, 11, 12]} empty="No drivers found." /> : null}

      {tab === "sources" && table ? <TableCard table={table} empty="No trips in this period." /> : null}
    </PageShell>
  )
}

function FilterSelect({
  label,
  value,
  all,
  width,
  items,
  onChange,
}: {
  label: string
  value: string
  all: string
  width: string
  items: Array<{ id: number; name: string }>
  onChange: (v: string) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-muted-foreground text-xs font-medium">{label}</label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className={width}>
          <SelectValue placeholder={all} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{all}</SelectItem>
          {items.map((d) => (
            <SelectItem key={d.id} value={String(d.id)}>
              {d.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function Stat({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-muted-foreground text-xs font-medium">{label}</CardTitle>
      </CardHeader>
      <CardContent className={`text-2xl font-bold ${className ?? ""}`}>{value}</CardContent>
    </Card>
  )
}

function SummaryStrip({ table }: { table: ReportTable }) {
  if (!table.summary?.length) return null
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {table.summary.map((s) => (
        <Stat key={s.label} label={s.label} value={s.value} />
      ))}
    </div>
  )
}

/** The report table on screen; `hide` drops columns that stay in the CSV and PDF. */
function TableCard({ table, hide = [], empty }: { table: ReportTable; hide?: number[]; empty: string }) {
  const hidden = new Set(hide)
  const numeric = new Set(table.numeric ?? [])
  const cols = table.columns.map((c, i) => ({ c, i })).filter(({ i }) => !hidden.has(i))
  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              {cols.map(({ c, i }) => (
                <TableHead key={c} className={`align-bottom leading-tight whitespace-normal ${numeric.has(i) ? "text-right" : ""}`}>
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols.length} className="text-muted-foreground h-24 text-center">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              table.rows.map((r, k) => (
                <TableRow key={k}>
                  {cols.map(({ i }) => (
                    <TableCell key={i} className={numeric.has(i) ? "text-right text-xs tabular-nums" : i === 0 ? "font-medium" : "text-xs"}>
                      {r[i]}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
          {table.totals && table.rows.length > 0 ? (
            <TableFooter>
              <TableRow>
                {cols.map(({ i }) => (
                  <TableCell key={i} className={numeric.has(i) ? "text-right text-xs font-semibold tabular-nums" : "text-xs font-semibold"}>
                    {table.totals![i]}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
        {table.footnote ? (
          <p className="text-muted-foreground flex items-start gap-1.5 border-t px-4 py-2 text-xs">
            <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {table.footnote}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
