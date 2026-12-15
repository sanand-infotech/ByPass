"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { recordTripEvents } from "@/lib/trips/events"
import { profileChargeForRow } from "@/lib/billing/source-profile"
import { activeProfiles, getSourceBillingProfiles } from "@/lib/data/source-billing"
import { describeDbError } from "@/lib/api/db-errors"

type Client = Awaited<ReturnType<typeof createClient>>

/**
 * When trips priced by a contractor source's billing profile go on an invoice, the profile's amount is
 * written onto each trip (as its fixed charge), so editing the profile later can't change an invoice that
 * already went out. Recomputed here on the server; nothing the browser sends is trusted for amounts.
 */
async function freezeProfileAmounts(supabase: Client, orgId: number, ids: number[]): Promise<string | null> {
  const { data: trips, error } = await supabase
    .from("trips")
    .select("id, funding_source, trip_type, space_type, wheel_chair, mileage, extra_passengers, charges_per_mile, fixed_charges, billed_at")
    .eq("org_id", orgId)
    .in("id", ids)
  // Without billed_at the billing step itself reports the missing migration.
  if (error) return missingColumn(error) ? null : describeDbError(error).message
  const sourceIds = [...new Set((trips ?? []).map((t) => t.funding_source).filter((id): id is number => id != null))]
  const profiles = activeProfiles(await getSourceBillingProfiles(supabase, orgId, sourceIds))
  if (profiles.size === 0) return null
  const byAmount = new Map<string, number[]>()
  for (const t of trips ?? []) {
    // Already on an earlier invoice: its amount is frozen already.
    if (t.billed_at) continue
    const price = t.funding_source ? profileChargeForRow({ ...t, billed_at: null }, profiles.get(t.funding_source)) : null
    if (!price) continue
    const key = price.amount.toFixed(2)
    byAmount.set(key, [...(byAmount.get(key) ?? []), t.id])
  }
  for (const [amount, group] of byAmount) {
    const { error: freezeError } = await supabase
      .from("trips")
      .update({ fixed_charges: amount, charges_per_mile: "0" })
      .eq("org_id", orgId)
      .in("id", group)
    if (freezeError) return describeDbError(freezeError).message
  }
  return null
}

/**
 * Marks trips as billed (or undoes it) after an invoice goes out. A billed
 * trip under a funding source that locks charges can no longer have its
 * charges or funding source changed.
 */
export async function markTripsBilledAction(
  tripIds: number[],
  billed: boolean,
  invoiceNumber: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canEdit(user, "billing")) return { ok: false, error: "You don't have permission to change billing." }
  const ids = [...new Set(tripIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 1000)
  if (ids.length === 0) return { ok: false, error: "No trips to update." }

  const supabase = await createClient()
  if (billed) {
    const freezeError = await freezeProfileAmounts(supabase, user.orgId, ids)
    if (freezeError) return { ok: false, error: freezeError }
  }
  const { data, error } = await supabase
    .from("trips")
    .update({ billed_at: billed ? new Date().toISOString() : null })
    .eq("org_id", user.orgId)
    .in("id", ids)
    .select("id")
  if (error) {
    return { ok: false, error: missingColumn(error) === "billed_at" ? "Billing status isn't enabled in this database yet (migration not applied)." : describeDbError(error).message }
  }
  const updated = (data ?? []).map((r) => r.id)
  const invoice = invoiceNumber.trim().slice(0, 80)
  await recordTripEvents(
    supabase,
    updated.map((tripId) => ({
      orgId: user.orgId as number,
      tripId,
      action: billed ? ("billed" as const) : ("unbilled" as const),
      userId: user.id,
      actorName: user.name,
      note: invoice ? `${billed ? "On" : "Removed from"} invoice ${invoice}` : null,
    }))
  )
  revalidatePath("/reports")
  return {
    ok: true,
    message: `${updated.length} trip${updated.length === 1 ? "" : "s"} ${billed ? "marked as billed" : "no longer marked billed"}.`,
  }
}
