import "server-only"

import { cache } from "react"

import { validTimeZone } from "@/lib/dates/zone"
import { DEFAULT_ORG_TIME_ZONE } from "@/lib/data/dispatch-settings"
import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"

export type OrgProfile = {
  id: number
  name: string
  /** The org's IANA zone (org.time_zone, else payment settings, else the default). */
  timeZone: string
  /** True when org.time_zone itself is set (not a fallback). */
  timeZoneSaved: boolean
  city: string | null
  region: string | null
  country: string | null
  latitude: number | null
  longitude: number | null
  /** False until migration 20261217000100 adds the profile columns: only the name can be saved. */
  profileSupported: boolean
}

type OrgRowRead = {
  id: number
  org_name: string | null
  admin: string | null
  time_zone?: string | null
  city?: string | null
  region?: string | null
  country?: string | null
  latitude?: number | null
  longitude?: number | null
}

const PROFILE_COLUMNS = ["time_zone", "city", "region", "country", "latitude", "longitude"]

/** The organization profile shown in Settings and used for Home's clock and weather. Per-request cached. */
export const getOrgProfile = cache(async (orgId: number): Promise<OrgProfile | null> => {
  const supabase = await createClient()
  const { data, missing } = await selectWithOptionalColumns<OrgRowRead>(
    (columns) => supabase.from("org").select(columns).eq("id", orgId).limit(1),
    ["id", "org_name", "admin"],
    PROFILE_COLUMNS
  )
  const row = data?.[0]
  if (!row) return null

  let timeZone = validTimeZone(row.time_zone)
  const timeZoneSaved = !!timeZone
  if (!timeZone) {
    const { data: ps } = await supabase.from("payment_settings").select("timezone").eq("org_id", orgId).limit(1).maybeSingle()
    timeZone = validTimeZone(ps?.timezone) ?? DEFAULT_ORG_TIME_ZONE
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
  return {
    id: row.id,
    name: row.org_name?.trim() || "Your organization",
    timeZone,
    timeZoneSaved,
    city: row.city?.trim() || null,
    region: row.region?.trim() || null,
    country: row.country?.trim() || null,
    latitude: num(row.latitude),
    longitude: num(row.longitude),
    profileSupported: missing.length === 0,
  }
})

/** The owner's display name, for "Ask <owner> to change it" messages. */
export const getOrgOwnerName = cache(async (orgId: number): Promise<string | null> => {
  const supabase = await createClient()
  const { data: org } = await supabase.from("org").select("admin").eq("id", orgId).limit(1).maybeSingle()
  if (!org?.admin) return null
  const { data: owner } = await supabase.from("users").select("name").eq("uuid", org.admin).limit(1).maybeSingle()
  return owner?.name?.trim() || null
})
