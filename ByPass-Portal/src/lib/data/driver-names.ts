import "server-only"

import { createClient } from "@/lib/supabase/server"

/** driver id -> display name (users.name via drivers.uuid), scoped to the org. */
export async function getDriverNames(orgId: number, driverIds: number[]): Promise<Map<number, string>> {
  const ids = [...new Set(driverIds)]
  const out = new Map<number, string>()
  if (ids.length === 0) return out
  const supabase = await createClient()
  const { data: drivers } = await supabase
    .from("drivers")
    .select("id, uuid")
    .eq("org_id", orgId)
    .in("id", ids)
  const uuids = (drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u)
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }
  const byUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  for (const d of drivers ?? []) out.set(d.id, (d.uuid && byUuid.get(d.uuid)) || `Driver #${d.id}`)
  return out
}
