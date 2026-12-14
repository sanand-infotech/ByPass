import "server-only"

import { profileChargeForRow } from "@/lib/billing/source-profile"
import { estimatedRevenue } from "@/lib/dispatch/metrics"
import { getDispatchRules, getFundingSourceRules, ratesForSource } from "@/lib/data/dispatch-settings"
import { activeProfiles, getSourceBillingProfiles } from "@/lib/data/source-billing"
import { summarizeProfit, type Grouping, type PayEntry, type ProfitSummary, type RevenueEntry } from "@/lib/reports/profit"
import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import { toAmount } from "@/lib/billing/bill"

/** Rows read per request; PostgREST caps a single response, so reads are paged up to MAX_ROWS. */
const PAGE = 1000
const MAX_ROWS = 50000

type TripRow = {
  id: number
  trip_date: string | null
  trip_status: string | null
  funding_source: number | null
  mileage: unknown
  charges_per_mile: string | null
  fixed_charges: string | null
  trip_type: string | null
  space_type: string | null
  wheel_chair: boolean | null
  extra_passengers: unknown
  billed_at?: string | null
}

export type SourceRevenue = {
  sourceId: number | null
  name: string
  trips: number
  revenue: number
  /** How many of these trips a billing profile priced. */
  profilePriced: number
  billed: number
}

export type RevenueReport = ProfitSummary & {
  /** Estimated value of trips in range that are booked but not completed yet (not in the totals). */
  pipeline: { trips: number; revenue: number }
  /** Completed trips with no line in any pay run yet: their driver pay isn't counted, so profit is too high by that much. */
  tripsWithoutPay: number
  bySource: SourceRevenue[]
  /** False when driver pay was left out (the viewer has no access to driver pay). */
  includesPay: boolean
  truncated: boolean
}

async function pagedTrips(orgId: number, from: string, to: string): Promise<{ rows: TripRow[]; truncated: boolean }> {
  const supabase = await createClient()
  const rows: TripRow[] = []
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = await selectWithOptionalColumns<TripRow>(
      (columns) =>
        supabase
          .from("trips")
          .select(columns)
          .eq("org_id", orgId)
          .gte("trip_date", from)
          .lte("trip_date", to)
          .or("trip_status.is.null,trip_status.neq.cancelled")
          .order("id", { ascending: true })
          .range(offset, offset + PAGE - 1),
      [
        "id", "trip_date", "trip_status", "funding_source", "mileage", "charges_per_mile", "fixed_charges",
        "trip_type", "space_type", "wheel_chair", "extra_passengers",
      ],
      ["billed_at"]
    )
    if (error || !data) break
    rows.push(...data)
    if (data.length < PAGE) return { rows, truncated: false }
  }
  return { rows, truncated: rows.length >= MAX_ROWS }
}

async function pagedPay(orgId: number, from: string, to: string) {
  const supabase = await createClient()
  const rows: { trip_id: number | null; trip_date: string | null; gross_amount: unknown }[] = []
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = await supabase
      .from("payment_run_items")
      .select("trip_id, trip_date, gross_amount")
      .eq("org_id", orgId)
      .gte("trip_date", from)
      .lte("trip_date", to)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error || !data) break
    rows.push(...data)
    if (data.length < PAGE) break
  }
  return rows
}

/**
 * Revenue (completed trips, priced by source billing profile, else the trip's own rates, else the source's
 * rate card or the org defaults), driver pay (gross pay-run amounts by trip date) and profit, grouped by week,
 * month or year.
 */
export async function getRevenueReport(
  orgId: number,
  range: { from: string; to: string },
  grouping: Grouping,
  options: { includePay: boolean; sourceNames: Map<number, string> }
): Promise<RevenueReport> {
  const supabase = await createClient()
  const [{ rows, truncated }, pay, rules, sources, profiles] = await Promise.all([
    pagedTrips(orgId, range.from, range.to),
    options.includePay ? pagedPay(orgId, range.from, range.to) : Promise.resolve([]),
    getDispatchRules(supabase, orgId),
    getFundingSourceRules(supabase, orgId),
    getSourceBillingProfiles(supabase, orgId).then(activeProfiles),
  ])

  const revenue: RevenueEntry[] = []
  const pipeline = { trips: 0, revenue: 0 }
  const bySource = new Map<number | null, SourceRevenue>()
  const completedIds = new Set<number>()

  for (const t of rows) {
    if (!t.trip_date) continue
    const profilePrice = t.funding_source ? profileChargeForRow(t, profiles.get(t.funding_source)) : null
    const rates = ratesForSource(t.funding_source ? sources.get(t.funding_source) : null, rules)
    const amount = estimatedRevenue(
      { status: t.trip_status, mileage: t.mileage, perMile: t.charges_per_mile, fixed: t.fixed_charges, charge: profilePrice?.amount ?? null },
      rates
    )
    const priced = !!profilePrice || toAmount(t.charges_per_mile) > 0 || toAmount(t.fixed_charges) > 0 || rates.perMile > 0 || rates.fixed > 0
    if (t.trip_status !== "completed") {
      pipeline.trips += 1
      pipeline.revenue += amount
      continue
    }
    completedIds.add(t.id)
    revenue.push({ date: t.trip_date, revenue: amount, sourceId: t.funding_source, priced })
    const key = t.funding_source ?? null
    const row =
      bySource.get(key) ??
      {
        sourceId: key,
        name: key == null ? "No contractor source" : (options.sourceNames.get(key) ?? `Source #${key}`),
        trips: 0,
        revenue: 0,
        profilePriced: 0,
        billed: 0,
      }
    row.trips += 1
    row.revenue += amount
    if (profilePrice) row.profilePriced += 1
    if (t.billed_at) row.billed += 1
    bySource.set(key, row)
  }

  const payEntries: PayEntry[] = pay
    .filter((p) => p.trip_date)
    .map((p) => ({ date: (p.trip_date as string).slice(0, 10), amount: toAmount(p.gross_amount) }))
  const paidTrips = new Set(pay.map((p) => p.trip_id).filter((id): id is number => id != null))

  const summary = summarizeProfit(revenue, payEntries, grouping, range)
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
  return {
    ...summary,
    pipeline: { trips: pipeline.trips, revenue: round2(pipeline.revenue) },
    tripsWithoutPay: options.includePay ? [...completedIds].filter((id) => !paidTrips.has(id)).length : 0,
    bySource: [...bySource.values()]
      .map((s) => ({ ...s, revenue: round2(s.revenue) }))
      .sort((a, b) => b.revenue - a.revenue || b.trips - a.trips),
    includesPay: options.includePay,
    truncated,
  }
}
