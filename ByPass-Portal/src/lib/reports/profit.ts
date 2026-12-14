// Revenue, driver pay and profit grouped by week, month or year. Pure and import-free so node:test can load it.

export type Grouping = "week" | "month" | "year"

export function isGrouping(v: unknown): v is Grouping {
  return v === "week" || v === "month" || v === "year"
}

export type RevenueEntry = { date: string; revenue: number; sourceId: number | null; priced: boolean }
export type PayEntry = { date: string; amount: number }

export type Bucket = {
  key: string
  label: string
  from: string
  to: string
  trips: number
  revenue: number
  driverPay: number
  profit: number
  /** Profit as a share of revenue, or null when there's no revenue. */
  margin: number | null
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function parse(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** The bucket a date falls in. Weeks start on `weekStart` (1 = Monday … 7 = Sunday). */
export function bucketOf(date: string, grouping: Grouping, weekStart = 1): { key: string; from: string; to: string; label: string } {
  const d = parse(date)
  if (grouping === "year") {
    const y = d.getUTCFullYear()
    return { key: String(y), from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) }
  }
  if (grouping === "month") {
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth()
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    const mm = String(m + 1).padStart(2, "0")
    return { key: `${y}-${mm}`, from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}`, label: `${MONTHS[m]} ${y}` }
  }
  // ISO weekday 1..7
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
  const back = (dow - weekStart + 7) % 7
  const start = new Date(d)
  start.setUTCDate(d.getUTCDate() - back)
  const end = new Date(start)
  end.setUTCDate(start.getUTCDate() + 6)
  const from = iso(start)
  const label = `${MONTHS[start.getUTCMonth()]} ${start.getUTCDate()} – ${MONTHS[end.getUTCMonth()]} ${end.getUTCDate()}, ${end.getUTCFullYear()}`
  return { key: from, from, to: iso(end), label }
}

export type ProfitSummary = {
  revenue: number
  driverPay: number
  profit: number
  margin: number | null
  trips: number
  unpricedTrips: number
  buckets: Bucket[]
}

/**
 * Sums revenue and driver pay into buckets. Every bucket between the first and last date is present
 * (zero when empty) so charts don't skip periods.
 */
export function summarizeProfit(
  revenue: RevenueEntry[],
  pay: PayEntry[],
  grouping: Grouping,
  range: { from: string; to: string },
  weekStart = 1
): ProfitSummary {
  const buckets = new Map<string, Bucket>()
  const ensure = (date: string) => {
    const b = bucketOf(date, grouping, weekStart)
    let bucket = buckets.get(b.key)
    if (!bucket) {
      bucket = { ...b, trips: 0, revenue: 0, driverPay: 0, profit: 0, margin: null }
      buckets.set(b.key, bucket)
    }
    return bucket
  }

  // Pre-create every bucket in range so quiet periods show as zero. For long ranges ("All time" reaches
  // back to 2000) start at the first period with data instead of decades of empty buckets.
  const firstData = [...revenue.map((r) => r.date), ...pay.map((p) => p.date)]
    .filter((d) => d >= range.from && d <= range.to)
    .sort()[0]
  const longRange = parse(range.to).getTime() - parse(range.from).getTime() > 2 * 366 * 86_400_000
  let cursor = longRange ? (firstData ?? range.to) : range.from
  for (let i = 0; i < 600 && cursor <= range.to; i++) {
    const b = ensure(cursor)
    const next = parse(b.to)
    next.setUTCDate(next.getUTCDate() + 1)
    cursor = iso(next)
  }

  let unpriced = 0
  for (const r of revenue) {
    if (r.date < range.from || r.date > range.to) continue
    const b = ensure(r.date)
    b.trips += 1
    b.revenue += r.revenue
    if (!r.priced) unpriced += 1
  }
  for (const p of pay) {
    if (p.date < range.from || p.date > range.to) continue
    ensure(p.date).driverPay += p.amount
  }

  const list = [...buckets.values()].sort((a, b) => a.from.localeCompare(b.from))
  let totalRevenue = 0
  let totalPay = 0
  let trips = 0
  for (const b of list) {
    b.revenue = round2(b.revenue)
    b.driverPay = round2(b.driverPay)
    b.profit = round2(b.revenue - b.driverPay)
    b.margin = b.revenue > 0 ? round2((b.profit / b.revenue) * 100) : null
    totalRevenue += b.revenue
    totalPay += b.driverPay
    trips += b.trips
  }
  const revenueTotal = round2(totalRevenue)
  const payTotal = round2(totalPay)
  const profit = round2(revenueTotal - payTotal)
  return {
    revenue: revenueTotal,
    driverPay: payTotal,
    profit,
    margin: revenueTotal > 0 ? round2((profit / revenueTotal) * 100) : null,
    trips,
    unpricedTrips: unpriced,
    buckets: list,
  }
}
