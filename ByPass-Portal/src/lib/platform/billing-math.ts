// Sanand's charges to an organisation for one month. Pure (no imports) so the tests load it directly.

export type BillingPlanNumbers = {
  monthlyFee: number
  perTripFee: number
  includedTrips: number
  taxPercent: number
}

export type InvoiceAmounts = {
  tripCount: number
  includedTrips: number
  billableTrips: number
  monthlyFee: number
  perTripFee: number
  tripAmount: number
  subtotal: number
  taxPercent: number
  taxAmount: number
  total: number
}

/** Rounds to paise. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Monthly fee, plus the per-trip fee for each completed trip past the included ones, plus tax (GST). */
export function computeInvoiceAmounts(plan: BillingPlanNumbers, tripCount: number): InvoiceAmounts {
  const trips = Math.max(0, Math.floor(tripCount))
  const includedTrips = Math.max(0, Math.floor(plan.includedTrips))
  const billableTrips = Math.max(0, trips - includedTrips)
  const monthlyFee = round2(Math.max(0, plan.monthlyFee))
  const perTripFee = round2(Math.max(0, plan.perTripFee))
  const taxPercent = Math.min(100, Math.max(0, plan.taxPercent))
  const tripAmount = round2(billableTrips * perTripFee)
  const subtotal = round2(monthlyFee + tripAmount)
  const taxAmount = round2((subtotal * taxPercent) / 100)
  return {
    tripCount: trips,
    includedTrips,
    billableTrips,
    monthlyFee,
    perTripFee,
    tripAmount,
    subtotal,
    taxPercent,
    taxAmount,
    total: round2(subtotal + taxAmount),
  }
}

/** "2026-12" -> first and last day of that month, or null for anything else. */
export function monthPeriod(month: string | null | undefined): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month ?? "")
  if (!m) return null
  const year = Number(m[1])
  const mon = Number(m[2])
  if (year < 2000 || year > 2100 || mon < 1 || mon > 12) return null
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const mm = String(mon).padStart(2, "0")
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(lastDay).padStart(2, "0")}` }
}

/** The month before the one `todayIso` (YYYY-MM-DD) falls in: the usual month to bill. */
export function previousMonth(todayIso: string): string {
  const [y, m] = todayIso.split("-").map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
}

/** YYYY-MM-DD plus whole days. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** BP-INV-202612-0007, then -2, -3 ... when earlier invoices for that month were voided. */
export function invoiceNumber(orgId: number, month: string, attempt: number): string {
  const base = `BP-INV-${month.replace("-", "")}-${String(orgId).padStart(4, "0")}`
  return attempt > 1 ? `${base}-${attempt}` : base
}
