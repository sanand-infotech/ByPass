import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { isMissingTableError } from "@/lib/api/db-errors"
import { validTimeZone } from "@/lib/dates/zone"
import { defaultRatesFor, rulesFromRow, type DispatchRules } from "@/lib/dispatch/rules"
import type { Rates } from "@/lib/billing/bill"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { Database } from "@/lib/supabase/database.types"

type Client = SupabaseClient<Database>

/**
 * The org's scheduling rules and default rates. A database without
 * dispatch_settings (migration not applied yet) or an org that never saved
 * them gets the defaults, so callers never have to handle "no settings".
 */
export async function getDispatchRules(supabase: Client, orgId: number): Promise<DispatchRules & { saved: boolean; enabled: boolean }> {
  const { data, error } = await supabase.from("dispatch_settings").select("*").eq("org_id", orgId).maybeSingle()
  if (error) return { ...rulesFromRow(null), saved: false, enabled: !isMissingTableError(error) }
  return { ...rulesFromRow(data as Record<string, unknown> | null), saved: !!data, enabled: true }
}

export type FundingSourceRules = {
  id: number
  name: string
  isActive: boolean
  requiresAuthorization: boolean
  baseRate: number | null
  perMileRate: number | null
  copay: number | null
  lockChargesAfterBilled: boolean
}

const RULE_COLUMNS = ["requires_authorization", "base_rate", "per_mile_rate", "copay", "lock_charges_after_billed"]

/** Funding sources with their billing rules; columns missing on an older database read as "no rule". */
export async function getFundingSourceRules(supabase: Client, orgId: number, ids?: number[]): Promise<Map<number, FundingSourceRules>> {
  if (ids && ids.length === 0) return new Map()
  const { data } = await selectWithOptionalColumns<Record<string, unknown>>(
    (columns) => {
      let q = supabase.from("funding_sources").select(columns).eq("org_id", orgId)
      if (ids) q = q.in("id", ids)
      return q
    },
    ["id", "name", "is_active"],
    RULE_COLUMNS
  )
  const num = (v: unknown) => (v == null || v === "" ? null : Number(v))
  return new Map(
    (data ?? []).map((r) => [
      Number(r.id),
      {
        id: Number(r.id),
        name: String(r.name ?? `Funding source #${r.id}`),
        isActive: r.is_active !== false,
        requiresAuthorization: r.requires_authorization === true,
        baseRate: num(r.base_rate),
        perMileRate: num(r.per_mile_rate),
        copay: num(r.copay),
        lockChargesAfterBilled: r.lock_charges_after_billed === true,
      },
    ])
  )
}

/** Default rates for a trip without its own: its funding source's rate card, else the org's. */
export function ratesForSource(source: FundingSourceRules | null | undefined, rules: DispatchRules): Rates {
  return defaultRatesFor(source ? { base_rate: source.baseRate, per_mile_rate: source.perMileRate } : null, rules)
}

/** The zone used when an org has not saved one (the settings form's default too). */
export const DEFAULT_ORG_TIME_ZONE = "America/New_York"

/**
 * The org's IANA time zone: org.time_zone (set by the owner in Settings), else the older
 * payment_settings.timezone, else DEFAULT_ORG_TIME_ZONE. A database without org.time_zone yet
 * (migration 20261217000100 pending) falls through to payment settings.
 */
export async function getOrgTimeZone(supabase: Client, orgId: number): Promise<string> {
  const { data: org, error: orgError } = await supabase.from("org").select("time_zone").eq("id", orgId).limit(1).maybeSingle()
  const fromOrg = orgError ? null : validTimeZone((org as { time_zone?: string | null } | null)?.time_zone)
  if (fromOrg) return fromOrg
  const { data, error } = await supabase.from("payment_settings").select("timezone").eq("org_id", orgId).limit(1).maybeSingle()
  if (error) return DEFAULT_ORG_TIME_ZONE
  return validTimeZone((data as { timezone?: string | null } | null)?.timezone) ?? DEFAULT_ORG_TIME_ZONE
}
