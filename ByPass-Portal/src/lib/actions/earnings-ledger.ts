"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canEdit, canView } from "@/lib/auth/permissions"
import {
  addAdjustment,
  addPendingTripBonus,
  deleteAdjustment,
  logPaymentAudit,
  moveTripAdjustmentsToPeriod,
  paymentErrorMessage,
  setPeriodStatus,
  upsertPeriod,
} from "@/lib/data/payments"
import { getTripBreadcrumbs, routeStats, type Crumb, type LatLon } from "@/lib/data/track-record"
import { generatePaymentRunAction } from "@/lib/actions/payments"
import { MAX_BONUS_AMOUNT } from "@/lib/payments/bonus"
import { PAYABLE_TRIP_STATUSES } from "@/lib/payments/ledger"
import { createClient } from "@/lib/supabase/server"

// Driver Earnings trip ledger: set a trip's bonus, approve the dates shown (the drivers then see their
// totals), and load a trip's GPS trace for the map.

const DATE = /^\d{4}-\d{2}-\d{2}$/
const money = (n: number) => Math.round(n * 100) / 100

type Result = { ok: true; warning?: string | null; message?: string } | { ok: false; error: string }

function periodLabel(from: string, to: string): string {
  const fmt = (d: string, year: boolean) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(year ? { year: "numeric" } : {}),
      timeZone: "UTC",
    })
  return from === to ? fmt(from, true) : `${fmt(from, false)} – ${fmt(to, true)}`
}

function validRange(from: unknown, to: unknown): from is string {
  return typeof from === "string" && typeof to === "string" && DATE.test(from) && DATE.test(to) && from <= to
}

/**
 * Sets the bonus on one trip (0 removes it). The bonus replaces the trip's earlier bonuses. On a trip
 * already in a pay run it goes on that trip's pay line straight away; otherwise it waits in the pay
 * period of the dates shown and is paid when those dates are approved.
 */
export async function setTripBonusAction(input: {
  tripId: number
  amount: number
  reason: string
  from: string
  to: string
}): Promise<Result> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "No organisation." }
  if (!canEdit(user, "pay")) return { ok: false, error: "You don't have permission to change driver pay." }
  const { tripId, from, to } = input
  if (!Number.isInteger(tripId) || tripId <= 0) return { ok: false, error: "That trip wasn't found." }
  if (!validRange(from, to)) return { ok: false, error: "Choose a valid date range." }
  const amount = money(Number(input.amount))
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: "Enter a bonus of zero or more." }
  if (amount > MAX_BONUS_AMOUNT) return { ok: false, error: `A single bonus can't be more than ${MAX_BONUS_AMOUNT.toLocaleString("en-US")}.` }
  const reason = (input.reason ?? "").trim().replace(/\s+/g, " ").slice(0, 200) || "Bonus"
  const orgId = user.orgId

  try {
    const supabase = await createClient()
    const { data: trip } = await supabase
      .from("trips")
      .select("id, driver_id, trip_date, trip_status")
      .eq("id", tripId)
      .eq("org_id", orgId)
      .maybeSingle()
    if (!trip || trip.driver_id == null) return { ok: false, error: "That trip wasn't found or has no driver." }
    if (!(PAYABLE_TRIP_STATUSES as readonly string[]).includes(String(trip.trip_status))) {
      return { ok: false, error: "Only finished trips can get a bonus." }
    }

    // The trip's pay line, if a run already has it.
    const { data: lines } = await supabase
      .from("payment_run_items")
      .select("id, payment_period_id, is_paid")
      .eq("org_id", orgId)
      .eq("trip_id", tripId)
    const line = (lines ?? []).find((l) => l.is_paid) ?? (lines ?? [])[0] ?? null
    if (line?.is_paid) return { ok: false, error: "This trip is already paid. Unmark it on Payment Run to change its pay." }

    let periodId: number
    if (line) {
      periodId = line.payment_period_id
    } else {
      const date = String(trip.trip_date ?? "").slice(0, 10)
      if (date < from || date > to) return { ok: false, error: "Show the dates that include this trip, then set its bonus." }
      const period = await upsertPeriod({ orgId, label: periodLabel(from, to), frequency: "custom", start: from, end: to })
      if (period.status === "paid" || period.status === "closed") {
        return { ok: false, error: `The pay period ${period.label} is ${period.status}; its pay is locked.` }
      }
      periodId = period.id
    }

    // Replace the trip's earlier bonuses (positive trip adjustments), wherever they wait.
    const { data: earlier } = await supabase
      .from("payment_adjustments")
      .select("id, payment_period_id")
      .eq("org_id", orgId)
      .eq("trip_id", tripId)
      .eq("is_deleted", false)
      .gt("amount", 0)
    let warning: string | null = null
    for (const a of earlier ?? []) {
      const r = await deleteAdjustment({ orgId, periodId: a.payment_period_id, adjustmentId: a.id })
      warning ??= r.warning
    }

    if (amount > 0) {
      if (line) {
        const r = await addAdjustment({
          orgId,
          periodId,
          driverId: trip.driver_id,
          amount,
          reason,
          tripId,
          userId: user.id,
          userEmail: user.email,
        })
        warning ??= r.warning
      } else {
        await addPendingTripBonus({ orgId, periodId, driverId: trip.driver_id, tripId, amount, reason, userId: user.id, userEmail: user.email })
      }
    }

    await logPaymentAudit({
      orgId,
      action: amount > 0 ? "adjustment_created" : "adjustment_deleted",
      periodId,
      driverId: trip.driver_id,
      actorUserId: user.id,
      actorEmail: user.email,
      details: { tripId, bonus: amount, reason, source: "driver_earnings_ledger" },
    })
    revalidatePath("/driver-earnings")
    revalidatePath("/payment-run")
    revalidatePath("/payment-reports")
    return { ok: true, warning }
  } catch (err) {
    return { ok: false, error: paymentErrorMessage(err, "Couldn't save the bonus.") }
  }
}

/**
 * Approves the driver pay for the dates shown: builds (or refreshes) the pay run for exactly those
 * dates, with every bonus set on them, and marks it approved. The drivers then see their totals.
 */
export async function approveLedgerAction(input: { from: string; to: string }): Promise<Result> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "No organisation." }
  if (!canEdit(user, "pay")) return { ok: false, error: "You don't have permission to approve driver pay." }
  const { from, to } = input
  if (!validRange(from, to)) return { ok: false, error: "Choose a valid date range." }
  const orgId = user.orgId
  const label = periodLabel(from, to)

  try {
    const period = await upsertPeriod({ orgId, label, frequency: "custom", start: from, end: to })
    if (period.status === "paid" || period.status === "closed") {
      return { ok: false, error: `The pay period ${period.label} is already ${period.status}.` }
    }

    // Bonuses set on trips not yet in any run come along into this period.
    const supabase = await createClient()
    const { data: trips } = await supabase
      .from("trips")
      .select("id")
      .eq("org_id", orgId)
      .gte("trip_date", from)
      .lte("trip_date", to)
      .not("driver_id", "is", null)
      .in("trip_status", [...PAYABLE_TRIP_STATUSES])
    const ids = (trips ?? []).map((t) => t.id)
    const withLine = new Set<number>()
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await supabase
        .from("payment_run_items")
        .select("trip_id")
        .eq("org_id", orgId)
        .in("trip_id", ids.slice(i, i + 300))
      for (const r of data ?? []) if (r.trip_id != null) withLine.add(r.trip_id)
    }
    await moveTripAdjustmentsToPeriod(orgId, period.id, ids.filter((id) => !withLine.has(id)))

    const run = await generatePaymentRunAction({ periodStart: from, periodEnd: to, frequency: "custom", label, regenerate: true })
    if (!run.ok) return run
    if (run.itemCount === 0) {
      return { ok: false, error: "No payable trips in these dates. Check that pay rates are set up in Payment Settings." }
    }

    await setPeriodStatus(orgId, period.id, "approved", user.id)
    await logPaymentAudit({
      orgId,
      action: "approved",
      periodId: period.id,
      actorUserId: user.id,
      actorEmail: user.email,
      details: { from, to, tripCount: run.itemCount, source: "driver_earnings_ledger" },
    })
    revalidatePath("/driver-earnings")
    revalidatePath("/payment-reports")
    revalidatePath("/payment-run")
    return { ok: true, message: `Approved ${run.itemCount} trip${run.itemCount === 1 ? "" : "s"} for ${label}. Drivers now see these totals.` }
  } catch (err) {
    return { ok: false, error: paymentErrorMessage(err, "Couldn't approve the pay.") }
  }
}

export type TripTrace = {
  points: Crumb[]
  pickup: LatLon | null
  drop: LatLon | null
  miles: number | null
  minutes: number | null
  failed: boolean
}

function point(raw: unknown): LatLon | null {
  if (typeof raw !== "string") return null
  const [a, b] = raw.split(",")
  const lat = Number(a)
  const lon = Number(b)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}

/** A trip's recorded GPS route (breadcrumbs) and its pickup and drop-off pins, for the ledger map. */
export async function loadTripTraceAction(tripId: number): Promise<{ ok: true; trace: TripTrace } | { ok: false; error: string }> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "No organisation." }
  if (!canView(user, "pay")) return { ok: false, error: "You don't have access to driver pay." }
  if (!Number.isInteger(tripId) || tripId <= 0) return { ok: false, error: "That trip wasn't found." }
  const supabase = await createClient()
  const { data: trip } = await supabase
    .from("trips")
    .select("id, pickup_latlong, drop_latlong")
    .eq("id", tripId)
    .eq("org_id", user.orgId)
    .maybeSingle()
  if (!trip) return { ok: false, error: "That trip wasn't found." }
  const crumbs = await getTripBreadcrumbs(tripId)
  const stats = crumbs.points.length > 1 ? routeStats(crumbs.points) : null
  return {
    ok: true,
    trace: {
      points: crumbs.points,
      pickup: point(trip.pickup_latlong),
      drop: point(trip.drop_latlong),
      miles: stats ? Math.round(stats.mi * 100) / 100 : null,
      minutes: stats ? stats.minutes : null,
      failed: crumbs.failed,
    },
  }
}
