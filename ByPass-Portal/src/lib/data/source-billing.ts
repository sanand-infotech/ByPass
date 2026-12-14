import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { isMissingTableError } from "@/lib/api/db-errors"
import { profileFromRow, type SourceBillingProfile } from "@/lib/billing/source-profile"
import type { Database } from "@/lib/supabase/database.types"

type Client = SupabaseClient<Database>

/**
 * Active and inactive billing profiles by funding source id. A database without the table (migration
 * 20261217000100 pending) has none, so every trip keeps today's pricing.
 */
export async function getSourceBillingProfiles(
  supabase: Client,
  orgId: number,
  fundingSourceIds?: number[]
): Promise<Map<number, SourceBillingProfile>> {
  if (fundingSourceIds && fundingSourceIds.length === 0) return new Map()
  let q = supabase.from("source_billing_profiles").select("*").eq("org_id", orgId)
  if (fundingSourceIds) q = q.in("funding_source_id", fundingSourceIds)
  const { data, error } = await q
  if (error) {
    // Pricing falls back to trip rates / rate cards rather than failing the page.
    if (!isMissingTableError(error)) console.error("source_billing_profiles read failed", error.message)
    return new Map()
  }
  return new Map((data ?? []).map((r) => {
    const p = profileFromRow(r as unknown as Record<string, unknown>)
    return [p.fundingSourceId, p]
  }))
}

/** Only the profiles that price trips (active ones). */
export function activeProfiles(map: Map<number, SourceBillingProfile>): Map<number, SourceBillingProfile> {
  return new Map([...map].filter(([, p]) => p.isActive))
}

export type SourceBillingRow = {
  sourceId: number
  sourceName: string
  sourceActive: boolean
  profile: SourceBillingProfile | null
}

/** Every contractor source with its billing profile (if any), for the Payment Profiles page. */
export async function getSourceBillingOverview(
  supabase: Client,
  orgId: number
): Promise<{ rows: SourceBillingRow[]; ready: boolean }> {
  const [{ data: sources }, profilesRead] = await Promise.all([
    supabase.from("funding_sources").select("id, name, is_active").eq("org_id", orgId).order("name", { ascending: true }),
    supabase.from("source_billing_profiles").select("*").eq("org_id", orgId),
  ])
  const ready = !profilesRead.error || !isMissingTableError(profilesRead.error)
  const profiles = new Map(
    (profilesRead.data ?? []).map((r) => {
      const p = profileFromRow(r as unknown as Record<string, unknown>)
      return [p.fundingSourceId, p]
    })
  )
  return {
    ready,
    rows: (sources ?? []).map((s) => ({
      sourceId: s.id,
      sourceName: s.name?.trim() || `Source #${s.id}`,
      sourceActive: s.is_active !== false,
      profile: profiles.get(s.id) ?? null,
    })),
  }
}
