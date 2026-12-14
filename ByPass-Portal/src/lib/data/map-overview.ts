import "server-only"

import { createClient } from "@/lib/supabase/server"

export type DriverMapStatus = "available" | "onroute" | "onbreak" | "other"

export type MapOverviewDriver = {
  id: number
  name: string
  onBreak: boolean
  lastEvent: string | null
  nextEvent: string | null
  speed: number | null
  lat: number | null
  lon: number | null
  status: DriverMapStatus
}

export function classifyDriverStatus(
  onBreak: boolean,
  lastEvent: string | null
): DriverMapStatus {
  if (onBreak) return "onbreak"
  const evt = (lastEvent ?? "").toLowerCase()
  if (
    evt.includes("available") ||
    evt.includes("waiting") ||
    evt.includes("idle") ||
    evt.includes("ready")
  ) {
    return "available"
  }
  if (
    evt.includes("en route") ||
    evt.includes("driving") ||
    evt.includes("pickup") ||
    evt.includes("drop") ||
    evt.includes("trip")
  ) {
    return "onroute"
  }
  return "other"
}

export function parseDriverCoord(raw: string | null): { lat: number | null; lon: number | null } {
  if (!raw) return { lat: null, lon: null }
  const [a, b] = raw.split(",")
  const lat = Number(a)
  const lon = Number(b)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { lat: null, lon: null }
  if (lat === 0 && lon === 0) return { lat: null, lon: null }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { lat: null, lon: null }
  return { lat, lon }
}

export async function getMapOverviewDrivers(orgId: number): Promise<MapOverviewDriver[]> {
  const supabase = await createClient()

  const { data: drivers } = await supabase
    .from("drivers")
    .select("id, uuid, on_break, last_event, next_event, last_location, speed, is_inactive")
    .eq("org_id", orgId)

  if (!drivers || drivers.length === 0) return []

  const activeDrivers = drivers.filter((d) => !d.is_inactive)
  const uuids = [...new Set(activeDrivers.map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))

  return activeDrivers
    .map((d) => {
      const { lat, lon } = parseDriverCoord(d.last_location)
      const onBreak = !!d.on_break
      return {
        id: d.id,
        name: (d.uuid && nameByUuid.get(d.uuid)) || `Driver #${d.id}`,
        onBreak,
        lastEvent: d.last_event,
        nextEvent: d.next_event,
        speed: d.speed,
        lat,
        lon,
        status: classifyDriverStatus(onBreak, d.last_event),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
