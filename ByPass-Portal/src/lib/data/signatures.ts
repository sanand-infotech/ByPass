import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { imageMime } from "@/lib/reports/trip-legs"
import type { Database } from "@/lib/supabase/database.types"

type Client = SupabaseClient<Database>

/** Stored signature bytes (number[]) as a data: URL, or null when they aren't a PNG / JPEG. */
export function signatureDataUrl(bytes: unknown): string | null {
  if (!Array.isArray(bytes) || bytes.length === 0) return null
  const arr = Uint8Array.from(bytes.map((b) => Number(b) & 0xff))
  const mime = imageMime(arr)
  return mime ? `data:${mime};base64,${Buffer.from(arr).toString("base64")}` : null
}

export type TripSignatures = {
  hasAppt: boolean
  hasReturn: boolean
  /** data: URLs, only when images were asked for. */
  appt: string | null
  ret: string | null
}

const chunk = <T,>(list: T[], size: number) => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/**
 * Which trips carry a passenger signature in trips.appt_sign / return_sign,
 * and with `images` the signatures themselves. The images are bytes in the
 * row, so large periods ask for presence only.
 */
export async function getTripSignatures(
  supabase: Client,
  orgId: number,
  tripIds: number[],
  images: boolean
): Promise<Map<number, TripSignatures>> {
  const out = new Map<number, TripSignatures>()
  const ids = [...new Set(tripIds)]
  if (ids.length === 0) return out
  const entry = (id: number) => {
    let e = out.get(id)
    if (!e) out.set(id, (e = { hasAppt: false, hasReturn: false, appt: null, ret: null }))
    return e
  }

  if (images) {
    for (const part of chunk(ids, 100)) {
      const { data } = await supabase.from("trips").select("id, appt_sign, return_sign").eq("org_id", orgId).in("id", part)
      for (const r of data ?? []) {
        const appt = signatureDataUrl(r.appt_sign)
        const ret = signatureDataUrl(r.return_sign)
        const e = entry(r.id)
        e.appt = appt
        e.ret = ret
        e.hasAppt = !!appt
        e.hasReturn = !!ret
      }
    }
    return out
  }

  for (const part of chunk(ids, 300)) {
    const [appt, ret] = await Promise.all([
      supabase.from("trips").select("id").eq("org_id", orgId).in("id", part).not("appt_sign", "is", null).not("appt_sign", "eq", "{}"),
      supabase.from("trips").select("id").eq("org_id", orgId).in("id", part).not("return_sign", "is", null).not("return_sign", "eq", "{}"),
    ])
    for (const r of appt.data ?? []) entry(r.id).hasAppt = true
    for (const r of ret.data ?? []) entry(r.id).hasReturn = true
  }
  return out
}

/** Each driver's name-independent details for a bill: licence and the signature on their user record. */
export async function getDriverSignatures(
  supabase: Client,
  orgId: number,
  driverIds: number[]
): Promise<Map<number, { license: string | null; signature: string | null }>> {
  const out = new Map<number, { license: string | null; signature: string | null }>()
  const ids = [...new Set(driverIds)]
  if (ids.length === 0) return out
  const { data: drivers } = await supabase.from("drivers").select("id, uuid, license_no").eq("org_id", orgId).in("id", ids)
  const uuids = [...new Set((drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, signature").in("uuid", uuids)
    : { data: [] as { uuid: string | null; signature: number[] | null }[] }
  const byUuid = new Map((users ?? []).map((u) => [u.uuid, signatureDataUrl(u.signature)]))
  for (const d of drivers ?? []) {
    const license = (d.license_no ?? "").trim()
    out.set(d.id, {
      license: license && license !== "null" ? license : null,
      signature: d.uuid ? (byUuid.get(d.uuid) ?? null) : null,
    })
  }
  return out
}
