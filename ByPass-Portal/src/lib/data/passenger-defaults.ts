import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { Database, SpaceType } from "@/lib/supabase/database.types"

export type PassengerTripDefaults = {
  spaceType: SpaceType | null
  fundingSourceId: number | null
  preferredDriverId: number | null
  homePhone: string | null
  language: string | null
}

export const DEFAULT_COLUMNS = ["default_space_type", "default_funding_source_id", "preferred_driver_id", "home_phone", "language"]

/**
 * Trip defaults per passenger. `enabled` is false on a database without the
 * columns yet (migration not applied): everyone then has no defaults.
 */
export async function getPassengerTripDefaults(
  supabase: SupabaseClient<Database>,
  orgId: number,
  ids?: number[]
): Promise<{ byId: Map<number, PassengerTripDefaults>; enabled: boolean }> {
  if (ids && ids.length === 0) return { byId: new Map(), enabled: true }
  const { data, missing } = await selectWithOptionalColumns<Record<string, unknown>>(
    (columns) => {
      let q = supabase.from("passengers").select(columns).eq("org_id", orgId)
      if (ids) q = q.in("id", ids)
      return q.limit(5000)
    },
    ["id"],
    DEFAULT_COLUMNS
  )
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
  const num = (v: unknown) => (v == null ? null : Number(v) || null)
  return {
    enabled: missing.length === 0,
    byId: new Map(
      (data ?? []).map((r) => [
        Number(r.id),
        {
          spaceType: (str(r.default_space_type) as SpaceType | null) ?? null,
          fundingSourceId: num(r.default_funding_source_id),
          preferredDriverId: num(r.preferred_driver_id),
          homePhone: str(r.home_phone),
          language: str(r.language),
        },
      ])
    ),
  }
}
