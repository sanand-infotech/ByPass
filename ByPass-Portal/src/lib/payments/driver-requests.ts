/**
 * Server-side checks for what drivers ask about their pay: early settlement requests and payout queries.
 * The driver app computes amounts for display; the server decides what is recorded. Pure, so it is unit
 * tested; the routes load the rows and call these.
 */

export type RequestTrip = { id: number; driver_id: number | null; trip_status: string | null }
export type RequestRunItem = { trip_id: number | null; driver_id: number; net_amount: number | null; paid_amount: number | null; is_paid: boolean | null }

const money = (n: number) => Math.round(n * 100) / 100

export type EarlyCheck =
  | {
      ok: true
      /** The amount to record: recomputed from pay lines when every trip has one, else the driver's estimate. */
      amount: number
      /** True when the amount came from the pay lines (the office can approve it as is). */
      verified: boolean
      /** Outstanding amount per trip that has a pay line. */
      outstanding: Record<number, number>
      estimatedTripIds: number[]
    }
  | { ok: false; status: number; code: string; error: string }

/**
 * Early settlement: every trip must be this driver's, completed, and not already paid in full.
 * Requested amounts above what the pay lines owe are not accepted.
 */
export function checkEarlySettlement(input: {
  driverId: number
  tripIds: number[]
  requestedAmount: number
  trips: RequestTrip[]
  runItems: RequestRunItem[]
}): EarlyCheck {
  const fail = (status: number, code: string, error: string): EarlyCheck => ({ ok: false, status, code, error })
  const ids = [...new Set(input.tripIds)]
  if (ids.length !== input.tripIds.length) return fail(400, "invalid_request", "A trip is listed twice.")
  if (!Number.isFinite(input.requestedAmount) || input.requestedAmount <= 0) {
    return fail(400, "invalid_request", "The requested amount must be more than zero.")
  }

  const byId = new Map(input.trips.map((t) => [t.id, t]))
  for (const id of ids) {
    const t = byId.get(id)
    if (!t || t.driver_id !== input.driverId) return fail(403, "forbidden", `Trip ${id} isn't one of your trips.`)
    if (t.trip_status !== "completed") return fail(409, "invalid_state", `Trip ${id} isn't completed yet.`)
  }

  const outstanding: Record<number, number> = {}
  for (const item of input.runItems) {
    if (item.trip_id == null || item.driver_id !== input.driverId || !ids.includes(item.trip_id)) continue
    const owed = money(Math.max(0, Number(item.net_amount ?? 0) - Number(item.paid_amount ?? 0)))
    if (item.is_paid && owed <= 0) return fail(409, "already_paid", `Trip ${item.trip_id} has already been paid.`)
    outstanding[item.trip_id] = money((outstanding[item.trip_id] ?? 0) + owed)
  }

  const estimatedTripIds = ids.filter((id) => !(id in outstanding))
  const owedTotal = money(Object.values(outstanding).reduce((s, n) => s + n, 0))
  if (estimatedTripIds.length === 0) {
    if (owedTotal <= 0) return fail(409, "already_paid", "These trips have nothing left to pay.")
    if (input.requestedAmount > owedTotal + 0.01) {
      return fail(409, "amount_mismatch", `These trips have ${owedTotal.toFixed(2)} left to pay. Refresh your earnings and try again.`)
    }
    return { ok: true, amount: owedTotal, verified: true, outstanding, estimatedTripIds }
  }
  // Some trips are not in a pay run yet: the office checks the estimate before paying.
  if (input.requestedAmount + 0.01 < owedTotal) {
    return fail(400, "invalid_request", "The requested amount is less than what the settled trips already owe.")
  }
  return { ok: true, amount: money(input.requestedAmount), verified: false, outstanding, estimatedTripIds }
}

/**
 * Payout query: the "confirmed" amount is the settled line the driver was looking at, read from the
 * database; a client-sent amount is ignored. Null when no matching line exists.
 */
export function confirmedLineFor(
  runItem: (RequestRunItem & { id: number }) | null,
  expected: { driverId: number; tripId: number }
): { id: number; amount: number } | null {
  if (!runItem || runItem.driver_id !== expected.driverId || runItem.trip_id !== expected.tripId) return null
  return { id: runItem.id, amount: money(Number(runItem.net_amount ?? 0)) }
}
