import "server-only"

import { describeDbError } from "@/lib/api/db-errors"
import { applyTripAdjustments, computePeriodTotals, tripAdjustmentTotal } from "@/lib/payments/bonus"
import { createClient } from "@/lib/supabase/server"
import type {
  PaymentAdjustmentsRow,
  PaymentAuditLogRow,
  PaymentPeriodsRow,
  PaymentProfilesRow,
  PaymentRunItemsRow,
  PaymentSettingsRow,
} from "@/lib/supabase/database.types"

export type PaymentSettings = PaymentSettingsRow
export type PaymentProfile = PaymentProfilesRow
export type PaymentPeriod = PaymentPeriodsRow
export type PaymentRunItem = PaymentRunItemsRow & { driver_name?: string | null }
export type PaymentAdjustment = PaymentAdjustmentsRow
export type PaymentAuditEntry = PaymentAuditLogRow

/**
 * A payment read or write that failed. The message is safe to show; the database error is logged.
 * Every helper below throws it instead of returning Supabase's `{ error }`, so a failed write can never
 * be reported as success and a failed read can never look like "no items".
 */
export class PaymentDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PaymentDataError"
  }
}

function check<R extends { error: unknown }>(result: R, what: string): R {
  if (result.error) {
    console.error(`[payments] ${what} failed`, result.error)
    const d = describeDbError(result.error as { code?: string; message?: string })
    throw new PaymentDataError(d.status >= 500 ? `Couldn't ${what}. Nothing was changed by this step; try again.` : d.message)
  }
  return result
}

/** For action catch blocks: a safe message for any error thrown while handling payments. */
export function paymentErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof PaymentDataError) return err.message
  console.error("[payments]", err)
  return fallback
}

/** Ported from PaymentRepository in the Flutter app (lib/controller/payments/payment_repository.dart).
 *
 * Every query filters on `org_id`, which is the only tenant boundary in this
 * database (see database_migration_payment_security.sql for the RLS that backs it up).
 */

export async function fetchSettings(orgId: number): Promise<PaymentSettings | null> {
  const supabase = await createClient()
  const { data } = check(await supabase
    .from("payment_settings")
    .select("*")
    .eq("org_id", orgId)
    .limit(1)
    .maybeSingle() as { data: PaymentSettings | null; error: unknown }, "load the payment settings")

  return data ?? null
}

export async function saveSettings(orgId: number, value: Omit<PaymentSettings, "id" | "created_at">) {
  const supabase = await createClient()
  const found = await supabase
    .from("payment_settings")
    .select("id")
    .eq("org_id", orgId)
    .limit(1)
    .maybeSingle() as { data: { id: number } | null; error: unknown }
  const existing = check(found, "load the payment settings").data

  const payload: Record<string, unknown> = { ...value }
  delete (payload as { id?: unknown }).id

  if (!existing) {
    check(await supabase.from("payment_settings").insert({ ...payload, org_id: orgId } as PaymentSettings), "save the payment settings")
    return
  }
  check(
    await supabase
      .from("payment_settings")
      .update(payload as Partial<PaymentSettings>)
      .eq("id", existing.id)
      .eq("org_id", orgId),
    "save the payment settings"
  )
}

export async function fetchProfiles(orgId: number): Promise<PaymentProfile[]> {
  const supabase = await createClient()
  const { data } = check(
    await supabase.from("payment_profiles").select("*").eq("org_id", orgId).order("scope").order("priority"),
    "load the pay profiles"
  )

  return (data ?? []).map((r) => r as PaymentProfile)
}

export async function saveProfile(orgId: number, profile: PaymentProfile) {
  const supabase = await createClient()
  const payload = { ...profile } as Record<string, unknown>
  delete payload.id
  payload.org_id = orgId
  payload.updated_at = new Date().toISOString()

  if (profile.id == 0) {
    return supabase.from("payment_profiles").insert(payload as never)
  }
  return supabase.from("payment_profiles").update(payload as never).eq("id", profile.id)
}

export async function deleteProfile(orgId: number, profileId: number) {
  const supabase = await createClient()
  return supabase
    .from("payment_profiles")
    .delete()
    .eq("id", profileId)
    .eq("org_id", orgId)
}

export async function fetchDriverOptions(orgId: number) {
  const supabase = await createClient()
  const { data } = (await supabase
    .from("drivers")
    .select("id, license_no, users(name)")
    .eq("org_id", orgId)
    .order("id")) as {
    data: Array<{
      id: number
      license_no: string | null
      users: { name?: string | null } | null
    }> | null
    error: unknown
  }

  return (data ?? []).map((r) => ({
    id: r.id,
    licenseNo: r.license_no,
    driverName: r.users?.name ?? null,
  }))
}

export async function fetchVehicleOptions(orgId: number) {
  const supabase = await createClient()
  const { data } = (await supabase
    .from("vehicles")
    .select("id, name, license_plate, vin, vehicle_group")
    .eq("org_id", orgId)
    .order("id")) as {
    data: Array<{
      id: number
      name: string | null
      license_plate: string | null
      vin: string | null
      vehicle_group: string | null
    }> | null
    error: unknown
  }

  return data ?? []
}

export async function fetchPeriods({
  orgId,
  from,
  to,
}: {
  orgId: number
  from?: string
  to?: string
}): Promise<PaymentPeriod[]> {
  const supabase = await createClient()
  let query = supabase
    .from("payment_periods")
    .select("*")
    .eq("org_id", orgId)

  if (to) query = query.lte("period_start", to)
  if (from) query = query.gte("period_end", from)

  const { data } = await query.order("period_start", { ascending: false })

  return (data ?? []).map((r) => r as PaymentPeriod)
}

export async function upsertPeriod({
  orgId,
  label,
  frequency,
  start,
  end,
}: {
  orgId: number
  label: string
  frequency: string
  start: string
  end: string
}): Promise<PaymentPeriod> {
  const supabase = await createClient()

  const found = await supabase
    .from("payment_periods")
    .select("*")
    .eq("org_id", orgId)
    .eq("period_start", start)
    .eq("period_end", end)
    .limit(1)
    .maybeSingle() as { data: PaymentPeriod | null; error: unknown }
  const existing = check(found, "load the payment period").data

  if (existing) {
    return existing
  }

  const created = await supabase
    .from("payment_periods")
    .insert({
      org_id: orgId,
      label,
      frequency,
      period_start: start,
      period_end: end,
      status: "draft",
    } as never)
    .select("*")
    .single()

  return check(created, "create the payment period").data as PaymentPeriod
}

export async function updatePeriodTotals(orgId: number, periodId: number, values: {
  tripCount: number
  driverCount: number
  totalGross: number
  totalAdjustments: number
  totalDeductions: number
  totalNet: number
  totalPaid: number
}) {
  const supabase = await createClient()
  const result = await supabase
    .from("payment_periods")
    .update({
      trip_count: values.tripCount,
      driver_count: values.driverCount,
      total_gross: values.totalGross,
      total_adjustments: values.totalAdjustments,
      total_deductions: values.totalDeductions,
      total_net: values.totalNet,
      total_paid: values.totalPaid,
    })
    .eq("id", periodId)
    .eq("org_id", orgId)
  check(result, "update the period totals")
}

export async function markPeriodGenerated({
  orgId,
  periodId,
  regenerated,
  userId,
}: {
  orgId: number
  periodId: number
  regenerated: boolean
  userId: number | null
}) {
  const supabase = await createClient()

  const { data: rows } = check(
    await supabase
      .from("payment_periods")
      .select("generation_count")
      .eq("id", periodId)
      .eq("org_id", orgId)
      .limit(1)
      .maybeSingle(),
    "load the payment period"
  )

  const current = rows?.generation_count ?? 0

  check(
    await supabase.from("payment_periods").update({
      status: "generated",
      generated_at: new Date().toISOString(),
      generated_by: userId,
      generation_count: regenerated ? current + 1 : 1,
    }).eq("id", periodId).eq("org_id", orgId),
    "mark the period generated"
  )
}

export const PERIOD_STATUSES = ["draft", "generated", "approved", "paid", "closed"] as const

export async function setPeriodStatus(orgId: number, periodId: number, status: string, userId: number) {
  if (!(PERIOD_STATUSES as readonly string[]).includes(status)) throw new PaymentDataError("Unknown period status.")
  const supabase = await createClient()
  const now = new Date().toISOString()
  const payload: Record<string, unknown> = { status }

  if (status === "paid") {
    payload.closed_at = now
    payload.closed_by = userId
  }
  if (status === "closed") {
    payload.closed_at = now
    payload.closed_by = userId
  }
  if (status === "approved") {
    payload.approved_at = now
    payload.approved_by = userId
  }

  const { data } = check(
    await supabase.from("payment_periods").update(payload as never).eq("id", periodId).eq("org_id", orgId).select("id"),
    "change the period status"
  )
  if (!data || data.length === 0) throw new PaymentDataError("That payment period wasn't found.")
}

export async function fetchRunItems(orgId: number, periodId: number): Promise<PaymentRunItem[]> {
  const supabase = await createClient()
  const { data } = check((await supabase
    .from("payment_run_items")
    .select("*,drivers(id,license_no,users(name))")
    .eq("payment_period_id", periodId)
    .eq("org_id", orgId)
    .order("driver_id")
    .order("trip_date")) as {
    data: Array<
      PaymentRunItemsRow & {
        drivers?: {
          id?: number
          license_no?: string | null
          users?: { name?: string | null } | null
        } | null
      }
    > | null
    error: unknown
  }, "load the run items")

  return (data ?? []).map((r) => {
    const driver = r.drivers as { id?: number; license_no?: string | null; users?: { name?: string | null } | null } | null
    const users = driver?.users
    return {
      ...r,
      driver_name: users?.name ?? null,
    } as PaymentRunItem
  })
}

export async function upsertRunItems(items: Array<Record<string, unknown>>) {
  const supabase = await createClient()
  if (items.length === 0) return

  const payload = items.map((e) => {
    const copy = { ...e }
    delete copy.driver_name
    delete copy.drivers
    return copy
  })

  check(
    await supabase.from("payment_run_items").upsert(payload as never, { onConflict: "payment_period_id,trip_id" }),
    "save the run items"
  )
}

export async function deleteRunItems(orgId: number, periodId: number, tripIds: number[]) {
  const supabase = await createClient()
  if (tripIds.length === 0) return
  check(
    await supabase
      .from("payment_run_items")
      .delete()
      .eq("payment_period_id", periodId)
      .eq("org_id", orgId)
      // Paid lines are never removed, even if their trip left the period.
      .eq("is_paid", false)
      .in("trip_id", tripIds),
    "remove outdated run items"
  )
}

export async function markItemPaid({
  orgId,
  itemId,
  amount,
  reference,
  note,
  userId,
}: {
  orgId: number
  itemId: number
  amount: number
  reference?: string | null
  note?: string | null
  userId: number
}) {
  if (!Number.isFinite(amount) || amount < 0) throw new PaymentDataError("The paid amount must be zero or more.")
  const supabase = await createClient()
  const { data } = check(await supabase.from("payment_run_items").update({
    is_paid: true,
    paid_amount: amount,
    paid_at: new Date().toISOString(),
    paid_by: userId,
    payment_reference: reference ?? null,
    payment_note: note ?? null,
    updated_at: new Date().toISOString(),
  }).eq("id", itemId).eq("org_id", orgId).select("id, driver_id, trip_id, trip_date, currency"), "mark the line paid")
  if (!data || data.length === 0) throw new PaymentDataError("That pay line wasn't found.")
  return data[0] as { id: number; driver_id: number | null; trip_id: number | null; trip_date: string | null; currency: string | null }
}

export async function unmarkItemPaid(orgId: number, itemId: number) {
  const supabase = await createClient()
  const { data } = check(await supabase.from("payment_run_items").update({
    is_paid: false,
    paid_amount: 0,
    paid_at: null,
    paid_by: null,
    updated_at: new Date().toISOString(),
  }).eq("id", itemId).eq("org_id", orgId).select("id, driver_id"), "mark the line unpaid")
  if (!data || data.length === 0) throw new PaymentDataError("That pay line wasn't found.")
  return data[0] as { id: number; driver_id: number | null }
}

export async function fetchAdjustments(orgId: number, periodId: number): Promise<PaymentAdjustment[]> {
  const supabase = await createClient()
  const { data } = check(
    await supabase
      .from("payment_adjustments")
      .select("*")
      .eq("payment_period_id", periodId)
      .eq("org_id", orgId)
      .eq("is_deleted", false)
      .order("id"),
    "load the adjustments"
  )

  return (data ?? []).map((r) => r as PaymentAdjustment)
}

export async function addAdjustment({
  orgId,
  periodId,
  driverId,
  amount,
  reason,
  tripId,
  userId,
  userEmail,
}: {
  orgId: number
  periodId: number
  driverId: number
  amount: number
  reason: string
  tripId?: number | null
  userId: number
  userEmail?: string | null
}) {
  if (!Number.isFinite(amount) || amount === 0) throw new PaymentDataError("Enter a non-zero amount.")
  if (!reason.trim()) throw new PaymentDataError("Give a reason for the adjustment.")
  const supabase = await createClient()
  const [period, driver] = await Promise.all([
    supabase.from("payment_periods").select("id, status").eq("id", periodId).eq("org_id", orgId).maybeSingle(),
    supabase.from("drivers").select("id").eq("id", driverId).eq("org_id", orgId).maybeSingle(),
  ])
  if (!check(period, "load the payment period").data) throw new PaymentDataError("That payment period wasn't found.")
  if (!check(driver, "load the driver").data) throw new PaymentDataError("That driver isn't in your organization.")
  const status = (period.data as { status?: string } | null)?.status
  if (status === "paid" || status === "closed") throw new PaymentDataError(`This period is ${status}; adjustments are locked.`)
  if (tripId != null) {
    // A trip adjustment is paid through that trip's pay line, so the line must be in this period, belong
    // to this driver and still be open.
    const line = await fetchTripLine(orgId, periodId, tripId)
    if (!line) throw new PaymentDataError(`Trip #${tripId} has no pay line in this period. Generate the run first.`)
    if (line.driver_id !== driverId) throw new PaymentDataError(`Trip #${tripId} was driven by another driver.`)
    if (line.is_paid) throw new PaymentDataError(`Trip #${tripId} is already marked paid. Unmark it first to change its pay.`)
  }
  check(await supabase.from("payment_adjustments").insert({
    org_id: orgId,
    payment_period_id: periodId,
    driver_id: driverId,
    trip_id: tripId ?? null,
    amount,
    reason,
    created_by: userId,
    created_by_email: userEmail ?? null,
  }), "add the adjustment")
  return afterSaved("saved", () =>
    tripId != null ? syncTripLine(orgId, periodId, tripId, amount) : refreshPeriodTotals(orgId, periodId)
  )
}

/**
 * A bonus for a trip that has no pay line yet (Driver Earnings, before approval). It waits in the
 * period as a trip adjustment; when the period's run is generated it is folded into the trip's line
 * like any other trip adjustment.
 */
export async function addPendingTripBonus({
  orgId,
  periodId,
  driverId,
  tripId,
  amount,
  reason,
  userId,
  userEmail,
}: {
  orgId: number
  periodId: number
  driverId: number
  tripId: number
  amount: number
  reason: string
  userId: number
  userEmail?: string | null
}) {
  if (!Number.isFinite(amount) || amount <= 0) throw new PaymentDataError("The bonus must be more than zero.")
  await requireOpenPeriod(orgId, periodId)
  const supabase = await createClient()
  check(
    await supabase.from("payment_adjustments").insert({
      org_id: orgId,
      payment_period_id: periodId,
      driver_id: driverId,
      trip_id: tripId,
      amount,
      reason,
      created_by: userId,
      created_by_email: userEmail ?? null,
    }),
    "add the bonus"
  )
}

/**
 * Move live trip adjustments of these trips (which have no pay line anywhere) into `periodId`, so
 * generating that period's run pays them. Adjustments in a paid or closed period stay where they are.
 */
export async function moveTripAdjustmentsToPeriod(orgId: number, periodId: number, tripIds: number[]) {
  if (tripIds.length === 0) return
  const supabase = await createClient()
  const locked = check(
    await supabase.from("payment_periods").select("id").eq("org_id", orgId).in("status", ["paid", "closed"]),
    "load locked periods"
  ).data as Array<{ id: number }> | null
  const lockedIds = (locked ?? []).map((p) => p.id)
  for (let i = 0; i < tripIds.length; i += 300) {
    let q = supabase
      .from("payment_adjustments")
      .update({ payment_period_id: periodId } as never)
      .eq("org_id", orgId)
      .eq("is_deleted", false)
      .neq("payment_period_id", periodId)
      .in("trip_id", tripIds.slice(i, i + 300))
    if (lockedIds.length) q = q.not("payment_period_id", "in", `(${lockedIds.join(",")})`)
    check(await q, "move the bonuses")
  }
}

/**
 * The adjustment row is already written, so a failure here must not read as "nothing saved" (a retry would
 * add it twice): it comes back as a warning. Regenerating the run applies the same numbers.
 */
async function afterSaved(what: "saved" | "removed", step: () => Promise<void>): Promise<{ warning: string | null }> {
  try {
    await step()
    return { warning: null }
  } catch (err) {
    console.error("[payments] adjustment follow-up failed", err)
    return {
      warning: `The adjustment was ${what}, but the pay line and totals couldn't be updated. Recalculate the period on Payment Run to apply it.`,
    }
  }
}

/** Assert a period exists in the org and is still open for pay changes. */
async function requireOpenPeriod(orgId: number, periodId: number) {
  const supabase = await createClient()
  const { data } = check(
    await supabase.from("payment_periods").select("id, status").eq("id", periodId).eq("org_id", orgId).maybeSingle(),
    "load the payment period"
  )
  if (!data) throw new PaymentDataError("That payment period wasn't found.")
  const status = (data as { status?: string }).status
  if (status === "paid" || status === "closed") throw new PaymentDataError(`This period is ${status}; adjustments are locked.`)
}

type TripLine = Pick<
  PaymentRunItemsRow,
  "id" | "driver_id" | "is_paid" | "net_amount" | "adjustment_amount" | "snapshot"
>

async function fetchTripLine(orgId: number, periodId: number, tripId: number): Promise<TripLine | null> {
  const supabase = await createClient()
  const { data } = check(
    await supabase
      .from("payment_run_items")
      .select("id, driver_id, is_paid, net_amount, adjustment_amount, snapshot")
      .eq("org_id", orgId)
      .eq("payment_period_id", periodId)
      .eq("trip_id", tripId)
      .limit(1)
      .maybeSingle(),
    "load the trip's pay line"
  )
  return (data as TripLine | null) ?? null
}

/**
 * Fold a trip's adjustments into its pay line (what the driver apps read) and refresh the period totals,
 * with the same arithmetic as the pay run. `change` is the amount just added, or minus the amount removed.
 */
async function syncTripLine(orgId: number, periodId: number, tripId: number, change: number) {
  const line = await fetchTripLine(orgId, periodId, tripId)
  if (!line || line.is_paid) return refreshPeriodTotals(orgId, periodId)
  const adjustments = await fetchAdjustments(orgId, periodId)
  const next = applyTripAdjustments(line, tripAdjustmentTotal(adjustments, tripId), change)
  const snapshot =
    line.snapshot && typeof line.snapshot === "object" && !Array.isArray(line.snapshot) ? { ...line.snapshot } : {}
  if (next.platform_margin != null) (snapshot as Record<string, unknown>).platform_margin = next.platform_margin
  const supabase = await createClient()
  check(
    await supabase
      .from("payment_run_items")
      .update({
        adjustment_amount: next.adjustment_amount,
        net_amount: next.net_amount,
        snapshot: snapshot as never,
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id", line.id)
      .eq("org_id", orgId)
      .eq("is_paid", false),
    "update the trip's pay line"
  )
  await refreshPeriodTotals(orgId, periodId, adjustments)
}

/** Recompute the period's stored totals from its lines and live adjustments (same rule as the pay run). */
async function refreshPeriodTotals(orgId: number, periodId: number, adjustments?: PaymentAdjustment[]) {
  const [items, adj] = await Promise.all([
    fetchRunItems(orgId, periodId),
    adjustments ? Promise.resolve(adjustments) : fetchAdjustments(orgId, periodId),
  ])
  await updatePeriodTotals(orgId, periodId, computePeriodTotals(items, adj))
}

/**
 * Soft-delete an adjustment (`is_deleted = true`) in an open period. A trip adjustment comes off its pay
 * line straight away; a line already marked paid has to be unmarked first.
 */
export async function deleteAdjustment({
  orgId,
  periodId,
  adjustmentId,
}: {
  orgId: number
  periodId: number
  adjustmentId: number
}): Promise<{ adjustment: PaymentAdjustment; warning: string | null }> {
  await requireOpenPeriod(orgId, periodId)
  const supabase = await createClient()
  const { data: found } = check(
    await supabase
      .from("payment_adjustments")
      .select("*")
      .eq("id", adjustmentId)
      .eq("org_id", orgId)
      .eq("payment_period_id", periodId)
      .eq("is_deleted", false)
      .maybeSingle(),
    "load the adjustment"
  )
  const adjustment = found as PaymentAdjustment | null
  if (!adjustment) throw new PaymentDataError("That adjustment wasn't found. It may already be removed.")
  if (adjustment.trip_id != null) {
    const line = await fetchTripLine(orgId, periodId, adjustment.trip_id)
    if (line?.is_paid) {
      throw new PaymentDataError(`Trip #${adjustment.trip_id} is already marked paid. Unmark it first to change its pay.`)
    }
  }
  const { data: updated } = check(
    await supabase
      .from("payment_adjustments")
      .update({ is_deleted: true })
      .eq("id", adjustmentId)
      .eq("org_id", orgId)
      .eq("payment_period_id", periodId)
      .eq("is_deleted", false)
      .select("id"),
    "remove the adjustment"
  )
  if (!updated || updated.length === 0) throw new PaymentDataError("That adjustment wasn't found. It may already be removed.")
  const tripId = adjustment.trip_id
  const { warning } = await afterSaved("removed", () =>
    tripId != null
      ? syncTripLine(orgId, periodId, tripId, -(Number(adjustment.amount) || 0))
      : refreshPeriodTotals(orgId, periodId)
  )
  return { adjustment, warning }
}

export async function logPaymentAudit({
  orgId,
  action,
  periodId,
  runItemId,
  driverId,
  actorUserId,
  actorEmail,
  details,
}: {
  orgId: number
  action: string
  periodId?: number | null
  runItemId?: number | null
  driverId?: number | null
  actorUserId?: number | null
  actorEmail?: string | null
  details?: Record<string, unknown>
}) {
  const supabase = await createClient()
  try {
    await supabase.from("payment_audit_log").insert({
      org_id: orgId,
      payment_period_id: periodId ?? null,
      run_item_id: runItemId ?? null,
      driver_id: driverId ?? null,
      action,
      actor_user_id: actorUserId ?? null,
      actor_email: actorEmail ?? null,
      details: details ?? {},
    } as never)
  } catch {
    // Auditing must never block the operation it is recording.
  }
}

export async function fetchAuditLog(periodId: number): Promise<PaymentAuditEntry[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from("payment_audit_log")
    .select("*")
    .eq("payment_period_id", periodId)
    .order("created_at", { ascending: false })

  return (data ?? []).map((r) => r as PaymentAuditEntry)
}

export async function fetchOrgRunItems({
  orgId,
  from,
  to,
  driverId,
}: {
  orgId: number
  from: string
  to: string
  driverId?: number
}): Promise<PaymentRunItem[]> {
  const supabase = await createClient()
  let query = supabase
    .from("payment_run_items")
    .select("*,drivers(id,license_no,users(name))")
    .eq("org_id", orgId)
    .gte("trip_date", from)
    .lte("trip_date", to)
    .order("trip_date", { ascending: false })
    .limit(1000)

  if (driverId) query = query.eq("driver_id", driverId)

  const { data } = (await query) as {
    data: Array<
      PaymentRunItemsRow & {
        drivers?: {
          id?: number
          license_no?: string | null
          users?: { name?: string | null } | null
        } | null
      }
    > | null
    error: unknown
  }
  return (data ?? []).map((r) => {
    const driver = r.drivers as {
      id?: number
      license_no?: string | null
      users?: { name?: string | null } | null
    } | null
    return {
      ...r,
      driver_name: driver?.users?.name ?? null,
    } as PaymentRunItem
  })
}

export async function fetchOrgPayoutDisputes(orgId: number) {
  const supabase = await createClient()
  const { data } = (await supabase
    .from("trip_payout_disputes")
    .select("*,drivers(id,users(name))")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(200)) as {
    data: Array<{
      id: number
      trip_id: number
      driver_id: number
      reason: string
      details: string | null
      reported_amount: number | null
      reported_currency: string | null
      status: string
      confirmed_amount: number | null
      resolution_note: string | null
      created_at: string
      drivers?: { users?: { name?: string | null } | null } | null
    }> | null
    error: unknown
  }

  return (data ?? []).map((r) => ({
    ...r,
    driver_name: r.drivers?.users?.name ?? `Driver #${r.driver_id}`,
  }))
}
