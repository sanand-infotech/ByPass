/**
 * Per-trip bonuses (and other trip-level adjustments) on a driver's pay line.
 *
 * A bonus is a `payment_adjustments` row with a `trip_id` and a positive amount. The pay run folds every
 * trip-level adjustment into that trip's line (`adjustment_amount`, `net_amount`), which is what the driver
 * apps read. Adding or removing one updates the line straight away with `applyTripAdjustments`, using the
 * same arithmetic as the run, so a regenerated run gives the same numbers.
 *
 * Pure and import-free so the unit tests can load it directly.
 */

const money = (n: number) => Math.round(n * 100) / 100

/** Quick picks for the bonus reason. "Other" asks for free text. */
export const BONUS_REASONS = ["Long-distance pickup", "Other"] as const
export type BonusReasonPick = (typeof BONUS_REASONS)[number]

/** A single bonus above this is almost certainly a typo (an extra zero). */
export const MAX_BONUS_AMOUNT = 10000

export type BonusAmountCheck = { ok: true; amount: number } | { ok: false; error: string }

/** Bonus amount from the form: a positive amount in dollars and cents. */
export function parseBonusAmount(input: string | number): BonusAmountCheck {
  const raw = typeof input === "number" ? input : input.trim() === "" ? NaN : Number(input.trim())
  if (!Number.isFinite(raw)) return { ok: false, error: "Enter the bonus amount." }
  const amount = money(raw)
  if (amount <= 0) return { ok: false, error: "The bonus must be more than zero." }
  if (amount > MAX_BONUS_AMOUNT) {
    return { ok: false, error: `A single bonus can't be more than ${MAX_BONUS_AMOUNT.toLocaleString("en-US")}.` }
  }
  return { ok: true, amount }
}

export type BonusReasonCheck = { ok: true; reason: string } | { ok: false; error: string }

/** The reason saved with the bonus: the quick pick, with an optional note; "Other" needs the note. */
export function resolveBonusReason(pick: string, note: string): BonusReasonCheck {
  const text = note.trim().replace(/\s+/g, " ")
  if (text.length > 200) return { ok: false, error: "Keep the reason under 200 characters." }
  if (!pick || pick === "Other") {
    return text ? { ok: true, reason: text } : { ok: false, error: "Say why the driver gets this bonus." }
  }
  return { ok: true, reason: text ? `${pick}: ${text}` : pick }
}

export type AdjustmentLike = {
  id: number
  trip_id: number | null
  driver_id: number
  amount: number | string | null
  reason?: string | null
}

/** Trip-level adjustments grouped by trip, in the order given. */
export function adjustmentsByTrip<T extends AdjustmentLike>(adjustments: readonly T[]): Map<number, T[]> {
  const out = new Map<number, T[]>()
  for (const a of adjustments) {
    if (a.trip_id == null) continue
    const list = out.get(a.trip_id) ?? []
    list.push(a)
    out.set(a.trip_id, list)
  }
  return out
}

/** Sum of a trip's adjustments (bonuses positive, deductions negative). */
export function tripAdjustmentTotal(adjustments: readonly AdjustmentLike[], tripId: number): number {
  return money(
    adjustments.reduce((s, a) => s + (a.trip_id === tripId ? Number(a.amount ?? 0) || 0 : 0), 0)
  )
}

/** Adjustments not tied to a trip: they are paid on top of the pay lines, not inside them. */
export function driverLevelAdjustmentTotal(adjustments: readonly AdjustmentLike[]): number {
  return money(adjustments.reduce((s, a) => s + (a.trip_id == null ? Number(a.amount ?? 0) || 0 : 0), 0))
}

/** "+$15.00 bonus · Long-distance pickup" / "−$5.00 deduction · Late". */
export function describeTripAdjustment(amount: number, reason: string | null | undefined, currency = "INR"): string {
  let formatted: string
  try {
    formatted = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Math.abs(amount))
  } catch {
    formatted = `$${Math.abs(amount).toFixed(2)}`
  }
  const label = amount >= 0 ? `+${formatted} bonus` : `−${formatted} deduction`
  return reason?.trim() ? `${label} · ${reason.trim()}` : label
}

export type PayLineLike = {
  net_amount: number | string | null
  adjustment_amount: number | string | null
  snapshot?: unknown
}

export type PayLineUpdate = {
  adjustment_amount: number
  net_amount: number
  /** New margin when the run recorded the trip's revenue, else null (leave the snapshot alone). */
  platform_margin: number | null
}

function snapshotNumber(snapshot: unknown, key: string): number | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null
  const v = (snapshot as Record<string, unknown>)[key]
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * A pay line after its trip's adjustments changed.
 *
 * The run sets `adjustment_amount = guarantee uplift + trip adjustments` and
 * `net_amount = calculated net + adjustment_amount`. The uplift is in the run's snapshot; for a line whose
 * snapshot lacks it, it is what the line held beyond the trip's adjustments before this change
 * (`tripAdjustmentTotal - change`).
 *
 * @param tripAdjustmentTotalNow sum of the trip's live adjustments after the change
 * @param change the amount just added (positive) or removed (negative of the removed amount)
 */
export function applyTripAdjustments(line: PayLineLike, tripAdjustmentTotalNow: number, change: number): PayLineUpdate {
  const oldAdjustment = Number(line.adjustment_amount ?? 0) || 0
  const oldNet = Number(line.net_amount ?? 0) || 0
  const calculatedNet = money(oldNet - oldAdjustment)
  const uplift = snapshotNumber(line.snapshot, "guarantee_uplift") ?? money(oldAdjustment - (tripAdjustmentTotalNow - change))
  const adjustment = money(uplift + tripAdjustmentTotalNow)
  const net = money(calculatedNet + adjustment)
  const revenue = snapshotNumber(line.snapshot, "trip_revenue")
  return { adjustment_amount: adjustment, net_amount: net, platform_margin: revenue == null ? null : money(revenue - net) }
}

export type PeriodItemLike = {
  driver_id: number
  gross_amount: number | string | null
  adjustment_amount: number | string | null
  deduction_amount?: number | string | null
  net_amount: number | string | null
  paid_amount: number | string | null
  is_paid: boolean | null
}

export type PeriodTotals = {
  tripCount: number
  driverCount: number
  totalGross: number
  totalAdjustments: number
  totalDeductions: number
  totalNet: number
  totalPaid: number
}

/** Period totals the way the pay run computes them: lines plus the adjustments not tied to a trip. */
export function computePeriodTotals(items: readonly PeriodItemLike[], adjustments: readonly AdjustmentLike[]): PeriodTotals {
  const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0
  const driverLevel = driverLevelAdjustmentTotal(adjustments)
  return {
    tripCount: items.length,
    driverCount: new Set(items.map((i) => i.driver_id)).size,
    totalGross: money(items.reduce((s, i) => s + n(i.gross_amount), 0)),
    totalAdjustments: money(items.reduce((s, i) => s + n(i.adjustment_amount), 0) + driverLevel),
    totalDeductions: money(items.reduce((s, i) => s + n(i.deduction_amount), 0)),
    totalNet: money(items.reduce((s, i) => s + n(i.net_amount), 0) + driverLevel),
    totalPaid: money(items.reduce((s, i) => s + (i.is_paid ? n(i.paid_amount) : 0), 0)),
  }
}
