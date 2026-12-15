"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describeDbError, isMissingTableError } from "@/lib/api/db-errors"
import { getCurrentUserResult } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"

// Billing profiles per contractor source: the rates every trip from that source is invoiced at.
// Amounts are stored per mile; the form converts from the org's distance unit before calling these.
const money = z.number().min(0, "Amounts can't be negative").max(100000)

const profileSchema = z.object({
  fundingSourceId: z.number().int().positive(),
  name: z.string().trim().min(1, "Give the profile a name").max(120),
  isActive: z.boolean(),
  baseFare: money,
  perMileRate: money,
  includedMiles: z.number().min(0).max(10000),
  minimumFare: money,
  wheelchairSurcharge: money,
  stretcherSurcharge: money,
  extraPassengerSurcharge: money,
  overrideTripRates: z.boolean(),
  notes: z.string().trim().max(500).optional().default(""),
})

export type SourceBillingProfileInput = z.input<typeof profileSchema>

type Result = { ok: true } | { ok: false; error: string }

const NOT_READY = "Source billing profiles need the database update (migration 20261217000100) applied first."

async function authorize() {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) return { error: "Sign in again." } as const
  if (!canEdit(auth.user, "billing")) {
    return { error: "You need Full access to Billing & revenue to change source billing profiles." } as const
  }
  return { user: auth.user, orgId: auth.user.orgId } as const
}

/** Creates or replaces the profile of one contractor source (one profile per source). */
export async function saveSourceBillingProfile(raw: SourceBillingProfileInput): Promise<Result> {
  const who = await authorize()
  if ("error" in who) return { ok: false, error: who.error as string }
  const parsed = profileSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  const v = parsed.data
  const supabase = await createClient()

  // The source must belong to this org (RLS also checks).
  const { data: source } = await supabase
    .from("funding_sources")
    .select("id")
    .eq("org_id", who.orgId)
    .eq("id", v.fundingSourceId)
    .maybeSingle()
  if (!source) return { ok: false, error: "That contractor source wasn't found." }

  const { error } = await supabase.from("source_billing_profiles").upsert(
    {
      org_id: who.orgId,
      funding_source_id: v.fundingSourceId,
      name: v.name,
      is_active: v.isActive,
      base_fare: v.baseFare,
      per_mile_rate: v.perMileRate,
      included_miles: v.includedMiles,
      minimum_fare: v.minimumFare,
      wheelchair_surcharge: v.wheelchairSurcharge,
      stretcher_surcharge: v.stretcherSurcharge,
      extra_passenger_surcharge: v.extraPassengerSurcharge,
      override_trip_rates: v.overrideTripRates,
      notes: v.notes || null,
      updated_at: new Date().toISOString(),
      updated_by: who.user.id,
    },
    { onConflict: "org_id,funding_source_id" }
  )
  if (error) return { ok: false, error: isMissingTableError(error) ? NOT_READY : describeDbError(error).message }

  revalidatePath("/payment-profiles")
  revalidatePath("/contractor-sources")
  revalidatePath("/revenue")
  return { ok: true }
}

/** Removes a source's profile: its trips go back to trip rates / the source's rate card. */
export async function deleteSourceBillingProfile(fundingSourceId: number): Promise<Result> {
  const who = await authorize()
  if ("error" in who) return { ok: false, error: who.error as string }
  if (!Number.isInteger(fundingSourceId) || fundingSourceId <= 0) return { ok: false, error: "Invalid source." }
  const supabase = await createClient()
  const { error } = await supabase
    .from("source_billing_profiles")
    .delete()
    .eq("org_id", who.orgId)
    .eq("funding_source_id", fundingSourceId)
  if (error) return { ok: false, error: isMissingTableError(error) ? NOT_READY : describeDbError(error).message }
  revalidatePath("/payment-profiles")
  revalidatePath("/contractor-sources")
  revalidatePath("/revenue")
  return { ok: true }
}
