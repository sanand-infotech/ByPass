import type { Metadata } from "next"
import Link from "next/link"
import { Info, TrendingUp } from "lucide-react"

import { RevenueChart } from "@/components/revenue/revenue-chart"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { canView } from "@/lib/auth/permissions"
import { requireFeature } from "@/lib/auth/require-feature"
import { getOrgMetrics } from "@/lib/data/org-metrics"
import { getOrgProfile } from "@/lib/data/org-profile"
import { getRevenueReport } from "@/lib/data/revenue"
import { todayInZone } from "@/lib/dates/zone"
import { formatRange, resolveDateRange } from "@/lib/dates/range"
import { formatMoney } from "@/lib/metrics/units"
import { isGrouping, type Grouping } from "@/lib/reports/profit"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Revenue & Profit" }

const GROUPINGS: { id: Grouping; label: string }[] = [
  { id: "week", label: "Weekly" },
  { id: "month", label: "Monthly" },
  { id: "year", label: "Yearly" },
]

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="bg-card rounded-xl border p-4 shadow-xs">
      <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tracking-tight tabular-nums",
          tone === "bad" && "text-destructive"
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-muted-foreground mt-0.5 text-xs">{hint}</p> : null}
    </div>
  )
}

export default async function RevenuePage({ searchParams }: PageProps<"/revenue">) {
  const user = await requireFeature("billing")
  if (!user.orgId) return <NoOrgNotice />
  const orgId = user.orgId

  const params = await searchParams
  const [org, metrics] = await Promise.all([getOrgProfile(orgId), getOrgMetrics(orgId)])
  const timeZone = org?.timeZone ?? "UTC"
  const today = todayInZone(timeZone)
  const { from, to, preset } = resolveDateRange(params, today, "year")
  const rawGroup = one(params.group)
  const grouping: Grouping = isGrouping(rawGroup) ? rawGroup : preset === "7d" || preset === "30d" ? "week" : "month"
  const includePay = canView(user, "pay")

  const supabase = await createClient()
  const { data: sources } = await supabase.from("funding_sources").select("id, name").eq("org_id", orgId)
  const sourceNames = new Map((sources ?? []).map((s) => [s.id, s.name?.trim() || `Source #${s.id}`]))

  const report = await getRevenueReport(orgId, { from, to }, grouping, { includePay, sourceNames })
  const money = (v: number | null | undefined) => formatMoney(v ?? 0, metrics.currency)

  const groupHref = (g: Grouping) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      const s = one(v)
      if (s && k !== "group") q.set(k, s)
    }
    q.set("group", g)
    return `/revenue?${q.toString()}`
  }
  const rows = report.buckets.filter((b) => b.trips > 0 || b.driverPay > 0)

  return (
    <PageShell>
      <PageHeader
        icon={TrendingUp}
        eyebrow="Reports"
        title="Revenue & Profit"
        description={<>What completed trips earned, what drivers were paid for them, and what was left. {formatRange(from, to)}.</>}
      />

      <div className="flex flex-wrap items-center gap-3">
        <DateRangeFilter from={from} to={to} preset={preset} presets={["30d", "year", "all"]} />
        <nav aria-label="Group by" className="bg-muted/60 inline-flex rounded-lg border p-0.5">
          {GROUPINGS.map((g) => (
            <Link
              key={g.id}
              href={groupHref(g.id)}
              aria-current={grouping === g.id ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                grouping === g.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {g.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Gross revenue" value={money(report.revenue)} hint={`${report.trips} completed trip${report.trips === 1 ? "" : "s"}`} />
        {report.includesPay ? (
          <>
            <Tile label="Driver pay" value={money(report.driverPay)} hint="Gross pay-run amounts" />
            <Tile label="Profit" value={money(report.profit)} tone={report.profit < 0 ? "bad" : undefined} hint="Revenue − driver pay" />
            <Tile label="Margin" value={report.margin == null ? "—" : `${report.margin.toFixed(1)}%`} hint="Profit ÷ revenue" />
          </>
        ) : (
          <Tile label="Booked, not completed" value={money(report.pipeline.revenue)} hint={`${report.pipeline.trips} upcoming or in-progress trips`} />
        )}
      </div>

      {report.tripsWithoutPay > 0 || report.unpricedTrips > 0 || report.truncated || !report.includesPay ? (
        <div className="text-muted-foreground grid gap-1 text-sm">
          {report.tripsWithoutPay > 0 ? (
            <p className="flex gap-1.5">
              <Info className="mt-0.5 size-4 shrink-0" />
              {report.tripsWithoutPay} completed trip{report.tripsWithoutPay === 1 ? " isn't" : "s aren't"} in a pay run yet, so their
              driver pay isn&apos;t counted and profit reads high until the pay run is generated.
            </p>
          ) : null}
          {report.unpricedTrips > 0 ? (
            <p className="flex gap-1.5">
              <Info className="mt-0.5 size-4 shrink-0" />
              {report.unpricedTrips} trip{report.unpricedTrips === 1 ? " has" : "s have"} no price: no rates on the trip, no billing
              profile or rate card for its source, and no default rates.
            </p>
          ) : null}
          {!report.includesPay ? (
            <p className="flex gap-1.5">
              <Info className="mt-0.5 size-4 shrink-0" />
              Driver pay and profit are hidden because your access doesn&apos;t include Driver pay.
            </p>
          ) : null}
          {report.truncated ? (
            <p className="flex gap-1.5">
              <Info className="mt-0.5 size-4 shrink-0" />
              This range has more trips than one report reads (50,000); pick a shorter range for exact totals.
            </p>
          ) : null}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>By {grouping}</CardTitle>
          <CardDescription>
            {report.includesPay ? "Revenue and driver pay per period, with profit as the line." : "Revenue per period."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {report.buckets.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing in this range.</p>
          ) : (
            <RevenueChart buckets={report.buckets} currency={metrics.currency} includesPay={report.includesPay} />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Periods</CardTitle>
            <CardDescription>Periods with no trips or pay are left out.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                  {report.includesPay ? (
                    <>
                      <TableHead className="text-right">Driver pay</TableHead>
                      <TableHead className="text-right">Profit</TableHead>
                      <TableHead className="text-right">Margin</TableHead>
                    </>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-muted-foreground text-center">
                      No completed trips in this range.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((b) => (
                    <TableRow key={b.key}>
                      <TableCell className="whitespace-nowrap">
                        <Link href={`/trips?from=${b.from}&to=${b.to}`} className="hover:underline">
                          {b.label}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{b.trips}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(b.revenue)}</TableCell>
                      {report.includesPay ? (
                        <>
                          <TableCell className="text-right tabular-nums">{money(b.driverPay)}</TableCell>
                          <TableCell className={cn("text-right font-medium tabular-nums", b.profit < 0 && "text-destructive")}>
                            {money(b.profit)}
                          </TableCell>
                          <TableCell className="text-muted-foreground text-right tabular-nums">
                            {b.margin == null ? "—" : `${b.margin.toFixed(1)}%`}
                          </TableCell>
                        </>
                      ) : null}
                    </TableRow>
                  ))
                )}
              </TableBody>
              {rows.length > 0 ? (
                <TableFooter>
                  <TableRow>
                    <TableCell>Total</TableCell>
                    <TableCell className="text-right tabular-nums">{report.trips}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(report.revenue)}</TableCell>
                    {report.includesPay ? (
                      <>
                        <TableCell className="text-right tabular-nums">{money(report.driverPay)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(report.profit)}</TableCell>
                        <TableCell className="text-right tabular-nums">{report.margin == null ? "—" : `${report.margin.toFixed(1)}%`}</TableCell>
                      </>
                    ) : null}
                  </TableRow>
                </TableFooter>
              ) : null}
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>By contractor source</CardTitle>
            <CardDescription>
              Priced by the source&apos;s{" "}
              <Link href="/payment-profiles#source-billing" className="text-primary hover:underline">
                billing profile
              </Link>{" "}
              where it has one.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Source</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.bySource.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-muted-foreground text-center">
                      No completed trips in this range.
                    </TableCell>
                  </TableRow>
                ) : (
                  report.bySource.map((s) => (
                    <TableRow key={s.sourceId ?? "none"}>
                      <TableCell>
                        {s.name}
                        {s.profilePriced > 0 ? (
                          <span className="text-muted-foreground block text-xs">{s.profilePriced} by billing profile</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.trips}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(s.revenue)}</TableCell>
                      <TableCell className="text-muted-foreground text-right tabular-nums">
                        {s.billed}/{s.trips}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {report.includesPay && report.pipeline.trips > 0 ? (
        <p className="text-muted-foreground text-sm">
          Not in the totals: {report.pipeline.trips} booked trip{report.pipeline.trips === 1 ? "" : "s"} in this range that
          aren&apos;t completed yet, worth about {money(report.pipeline.revenue)}.
        </p>
      ) : null}
    </PageShell>
  )
}
