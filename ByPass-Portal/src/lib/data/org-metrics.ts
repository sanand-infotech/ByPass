import "server-only"

import { cache } from "react"
import type { SupabaseClient } from "@supabase/supabase-js"

import { asCurrency, asDistanceUnit, DEFAULT_METRICS, type OrgMetrics } from "@/lib/metrics/units"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { Database } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"

export type OrgMetricsState = OrgMetrics & {
  /** False until migration 20261215000100 adds payment_settings.distance_unit: only miles can be used. */
  unitSupported: boolean
  /** The org has saved payment settings (else the defaults are shown). */
  saved: boolean
}

/** The org's distance unit and currency (payment_settings), with safe defaults. */
export async function readOrgMetrics(supabase: SupabaseClient<Database>, orgId: number): Promise<OrgMetricsState> {
  const { data, error, missing } = await selectWithOptionalColumns<{ currency?: string; distance_unit?: string }>(
    (columns) => supabase.from("payment_settings").select(columns).eq("org_id", orgId).limit(1),
    ["currency"],
    ["distance_unit"]
  )
  const row = !error ? data?.[0] : undefined
  return {
    distanceUnit: row ? asDistanceUnit(row.distance_unit) : DEFAULT_METRICS.distanceUnit,
    currency: row ? asCurrency(row.currency) : DEFAULT_METRICS.currency,
    unitSupported: !error && !missing.includes("distance_unit"),
    saved: !!row,
  }
}

/** Per-request cached org metrics for server components. */
export const getOrgMetrics = cache(async (orgId: number): Promise<OrgMetricsState> => {
  return readOrgMetrics(await createClient(), orgId)
})
