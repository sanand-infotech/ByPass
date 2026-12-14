import "server-only"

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

/** Ported from PaymentRepository in the Flutter app (lib/controller/payments/payment_repository.dart).
 *
 * Every query filters on `org_id`, which is the only tenant boundary in this
 * database (see database_migration_payment_security.sql for the RLS that backs it up).
 */

export async function fetchSettings(orgId: number): Promise<PaymentSettings | null> {
  const supabase = await createClient()
  const { data } = await supabase
    .from("payment_settings")
    .select("*")
    .eq("org_id", orgId)
    .limit(1)
    .maybeSingle() as { data: PaymentSettings | null; error: unknown }

  return data ?? null
}

export async function saveSettings(orgId: number, value: Omit<PaymentSettings, "id" | "created_at">) {
  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("payment_settings")
    .select("id")
    .eq("org_id", orgId)
    .limit(1)
    .maybeSingle() as { data: { id: number } | null; error: unknown }

  const payload: Record<string, unknown> = { ...value }
  delete (payload as { id?: unknown }).id

  if (!existing) {
    return supabase.from("payment_settings").insert({ ...payload, org_id: orgId } as PaymentSettings)
  }
  return supabase
    .from("payment_settings")
    .update(payload as Partial<PaymentSettings>)
    .eq("id", existing.id)
}

export async function fetchProfiles(orgId: number): Promise<PaymentProfile[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from("payment_profiles")
    .select("*")
    .eq("org_id", orgId)
    .order("scope")
    .order("priority")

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

  const { data: existing } = await supabase
    .from("payment_periods")
    .select("*")
    .eq("org_id", orgId)
    .eq("period_start", start)
    .eq("period_end", end)
    .limit(1)
    .maybeSingle() as { data: PaymentPeriod | null; error: unknown }

  if (existing) {
    return existing
  }

  const { data } = await supabase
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

  return data as PaymentPeriod
}

export async function updatePeriodTotals(periodId: number, values: {
  tripCount: number
  driverCount: number
  totalGross: number
  totalAdjustments: number
  totalDeductions: number
  totalNet: number
  totalPaid: number
}) {
  const supabase = await createClient()
  return supabase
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
}

export async function markPeriodGenerated({
  periodId,
  regenerated,
  userId,
}: {
  periodId: number
  regenerated: boolean
  userId: number | null
}) {
  const supabase = await createClient()

  const { data: rows } = await supabase
    .from("payment_periods")
    .select("generation_count")
    .eq("id", periodId)
    .limit(1)
    .maybeSingle()

  const current = rows?.generation_count ?? 0

  return supabase.from("payment_periods").update({
    status: "generated",
    generated_at: new Date().toISOString(),
    generated_by: userId,
    generation_count: regenerated ? current + 1 : 1,
  }).eq("id", periodId)
}

export async function setPeriodStatus(periodId: number, status: string, userId: number) {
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

  return supabase.from("payment_periods").update(payload as never).eq("id", periodId)
}

export async function fetchRunItems(periodId: number): Promise<PaymentRunItem[]> {
  const supabase = await createClient()
  const { data } = (await supabase
    .from("payment_run_items")
    .select("*,drivers(id,license_no,users(name))")
    .eq("payment_period_id", periodId)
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
  }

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

  return supabase
    .from("payment_run_items")
    .upsert(payload as never, { onConflict: "payment_period_id,trip_id" })
}

export async function deleteRunItems(periodId: number, tripIds: number[]) {
  const supabase = await createClient()
  if (tripIds.length === 0) return
  return supabase
    .from("payment_run_items")
    .delete()
    .eq("payment_period_id", periodId)
    .in("trip_id", tripIds)
}

export async function markItemPaid({
  itemId,
  amount,
  reference,
  note,
  userId,
}: {
  itemId: number
  amount: number
  reference?: string | null
  note?: string | null
  userId: number
}) {
  const supabase = await createClient()
  return supabase.from("payment_run_items").update({
    is_paid: true,
    paid_amount: amount,
    paid_at: new Date().toISOString(),
    paid_by: userId,
    payment_reference: reference ?? null,
    payment_note: note ?? null,
    updated_at: new Date().toISOString(),
  }).eq("id", itemId)
}

export async function unmarkItemPaid(itemId: number) {
  const supabase = await createClient()
  return supabase.from("payment_run_items").update({
    is_paid: false,
    paid_amount: 0,
    paid_at: null,
    paid_by: null,
    updated_at: new Date().toISOString(),
  }).eq("id", itemId)
}

export async function fetchAdjustments(periodId: number): Promise<PaymentAdjustment[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from("payment_adjustments")
    .select("*")
    .eq("payment_period_id", periodId)
    .eq("is_deleted", false)
    .order("id")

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
  const supabase = await createClient()
  return supabase.from("payment_adjustments").insert({
    org_id: orgId,
    payment_period_id: periodId,
    driver_id: driverId,
    trip_id: tripId ?? null,
    amount,
    reason,
    created_by: userId,
    created_by_email: userEmail ?? null,
  })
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
