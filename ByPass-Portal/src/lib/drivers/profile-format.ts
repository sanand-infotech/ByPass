/**
 * Pure helpers for the driver profile page: earnings range filter, earnings
 * totals, and reading the free-form trip feedback JSON.
 */

export type EarningsRange = "7d" | "30d" | "90d" | "all"

export const RANGE_OPTIONS: { id: EarningsRange; label: string }[] = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "all", label: "Lifetime" },
]

export function parseRange(raw: string | string[] | undefined): EarningsRange {
  const v = Array.isArray(raw) ? raw[0] : raw
  return v === "7d" || v === "30d" || v === "90d" || v === "all" ? v : "30d"
}

/** yyyy-mm-dd (UTC) of the first day inside the range, or null for lifetime. */
export function rangeStartDate(range: EarningsRange, now: Date = new Date()): string | null {
  if (range === "all") return null
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  d.setUTCDate(d.getUTCDate() - (days - 1))
  return d.toISOString().slice(0, 10)
}

export type EarningsItem = {
  trip_date: string | null
  net_amount: number | null
  paid_amount: number | null
  is_paid: boolean | null
}

export type EarningsSummary = {
  trips: number
  net: number
  paid: number
  unpaid: number
  average: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Totals for items whose trip_date is on/after `from` (null = all of them). */
export function summarizeEarnings(items: EarningsItem[], from: string | null): EarningsSummary {
  let trips = 0
  let net = 0
  let paid = 0
  for (const i of items) {
    if (from && (!i.trip_date || i.trip_date.slice(0, 10) < from)) continue
    trips += 1
    net += Number(i.net_amount ?? 0)
    paid += i.is_paid ? Number(i.paid_amount ?? i.net_amount ?? 0) : 0
  }
  return {
    trips,
    net: round2(net),
    paid: round2(paid),
    unpaid: round2(Math.max(0, net - paid)),
    average: trips ? round2(net / trips) : 0,
  }
}

export type ParsedFeedback = { rating: number | null; text: string | null }

/** Feedback is stored as free-form JSON ({rating, feedback}); tolerate other key names. */
export function parseFeedback(raw: unknown): ParsedFeedback | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const ratingRaw = o.rating ?? o.stars ?? o.score
  const rating = typeof ratingRaw === "number" ? ratingRaw : Number(ratingRaw)
  const textRaw = o.feedback ?? o.comment ?? o.text ?? o.message
  const text = typeof textRaw === "string" && textRaw.trim() ? textRaw.trim() : null
  const r = Number.isFinite(rating) && ratingRaw !== null && ratingRaw !== "" && ratingRaw !== undefined ? rating : null
  if (r == null && !text) return null
  return { rating: r, text }
}

export function averageRating(items: (ParsedFeedback | null)[]): number | null {
  const ratings = items.map((f) => f?.rating).filter((r): r is number => typeof r === "number")
  if (ratings.length === 0) return null
  return Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
}

export function formatMoney(amount: number, currency = "INR"): string {
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency }).format(amount)
  } catch {
    return currency + " " + amount.toFixed(2)
  }
}
