"use server"

import { getCurrentUserResult } from "@/lib/auth/current-user"
import { canView } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { sanitizeSearch } from "@/lib/trips/filters"

export type SearchHit = { id: string; label: string; detail: string | null; href: string }
export type SearchResults = {
  drivers: SearchHit[]
  passengers: SearchHit[]
  vehicles: SearchHit[]
  trips: SearchHit[]
}

const EMPTY: SearchResults = { drivers: [], passengers: [], vehicles: [], trips: [] }

/**
 * Powers the ⌘K palette: finds drivers and passengers by name, phone or
 * email, vehicles by name, plate or VIN, and trips by number. Org-scoped
 * (RLS plus an explicit org filter) and capped at a handful per group.
 */
export async function globalSearch(raw: string): Promise<SearchResults> {
  const all = await searchAll(raw)
  const result = await getCurrentUserResult()
  if (result.status !== "ok") return EMPTY
  const user = result.user
  // Records from a feature the owner set to No access for this person are left out.
  return {
    drivers: canView(user, "drivers") ? all.drivers : [],
    passengers: canView(user, "passengers") ? all.passengers : [],
    vehicles: canView(user, "vehicles") ? all.vehicles : [],
    trips: canView(user, "dispatch") ? all.trips : [],
  }
}

async function searchAll(raw: string): Promise<SearchResults> {
  const q = sanitizeSearch(raw)
  if (q.length < 2) return EMPTY
  const result = await getCurrentUserResult()
  if (result.status !== "ok" || !result.user.orgId) return EMPTY
  const orgId = result.user.orgId
  const supabase = await createClient()
  const like = `*${q}*`

  const [{ data: people }, { data: vehicles }, { data: trips }] = await Promise.all([
    supabase
      .from("users")
      .select("uuid, name, mobile, email, user_type")
      .eq("org_id", orgId)
      .in("user_type", ["driver", "passenger"])
      .or(`name.ilike.${like},mobile.ilike.${like},email.ilike.${like}`)
      .limit(20),
    supabase
      .from("vehicles")
      .select("id, name, license_plate, make, model")
      .eq("org_id", orgId)
      .or(`name.ilike.${like},license_plate.ilike.${like},vin.ilike.${like}`)
      .limit(5),
    supabase
      .from("trips")
      .select("id, trip_number, appointment_date, trip_status")
      .eq("org_id", orgId)
      .ilike("trip_number", `%${q}%`)
      .order("appointment_date", { ascending: false, nullsFirst: false })
      .limit(5),
  ])

  const uuids = (people ?? []).map((p) => p.uuid).filter((u): u is string => !!u)
  const [{ data: drivers }, { data: passengers }] = uuids.length
    ? await Promise.all([
        supabase.from("drivers").select("id, uuid").eq("org_id", orgId).in("uuid", uuids),
        supabase.from("passengers").select("id, uuid").eq("org_id", orgId).in("uuid", uuids),
      ])
    : [{ data: [] as { id: number; uuid: string | null }[] }, { data: [] as { id: number; uuid: string | null }[] }]
  const personByUuid = new Map((people ?? []).map((p) => [p.uuid, p]))
  const contact = (u: string | null) => {
    const p = u ? personByUuid.get(u) : null
    return [p?.mobile, p?.email].filter(Boolean).join(" · ") || null
  }

  return {
    drivers: (drivers ?? []).slice(0, 6).map((d) => ({
      id: `d${d.id}`,
      label: personByUuid.get(d.uuid ?? "")?.name ?? `Driver #${d.id}`,
      detail: contact(d.uuid),
      href: `/drivers/${d.id}`,
    })),
    passengers: (passengers ?? []).slice(0, 6).map((p) => {
      const name = personByUuid.get(p.uuid ?? "")?.name ?? `Passenger #${p.id}`
      return { id: `p${p.id}`, label: name, detail: contact(p.uuid), href: `/passengers?q=${encodeURIComponent(name)}` }
    }),
    vehicles: (vehicles ?? []).map((v) => ({
      id: `v${v.id}`,
      label: v.name || v.license_plate || `Vehicle #${v.id}`,
      detail: [v.license_plate, [v.make, v.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || null,
      href: `/vehicles/${v.id}`,
    })),
    trips: (trips ?? []).map((t) => ({
      id: `t${t.id}`,
      label: t.trip_number ?? `Trip #${t.id}`,
      detail: [t.appointment_date, t.trip_status].filter(Boolean).join(" · ") || null,
      href: `/trips?q=${encodeURIComponent(t.trip_number ?? String(t.id))}`,
    })),
  }
}
