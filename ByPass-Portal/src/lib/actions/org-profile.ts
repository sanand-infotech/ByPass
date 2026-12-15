"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { getCurrentUserResult } from "@/lib/auth/current-user"
import { isValidTimeZone } from "@/lib/dates/time-zones"
import { searchPlaces as searchOpenMeteo } from "@/lib/data/weather"
import { createClient } from "@/lib/supabase/server"
import { missingColumn } from "@/lib/supabase/optional-columns"
import type { GeoPlace } from "@/lib/weather/codes"
import { describeDbError } from "@/lib/api/db-errors"

const profileSchema = z.object({
  name: z.string().trim().min(1, "Organization name is required").max(120),
  timeZone: z.string().trim().refine(isValidTimeZone, "Pick a time zone from the list"),
  place: z
    .object({
      city: z.string().trim().min(1).max(120),
      region: z.string().trim().max(120).nullable(),
      country: z.string().trim().max(120).nullable(),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .nullable(),
})

export type OrgProfileInput = z.input<typeof profileSchema>

/**
 * Saves the organization profile: name, time zone and location (for Home's clock and weather). Owner only,
 * which the database also enforces (org_update allows only org.admin). The time zone is copied to
 * payment_settings.timezone when that row exists, so pay periods keep using the same zone.
 */
export async function saveOrgProfile(raw: OrgProfileInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) return { ok: false, error: "Sign in again." }
  if (!auth.user.isOrgAdmin) return { ok: false, error: "Only the organization owner can change the organization profile." }

  const parsed = profileSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  const v = parsed.data
  const orgId = auth.user.orgId
  const supabase = await createClient()

  const { error } = await supabase
    .from("org")
    .update({
      org_name: v.name,
      time_zone: v.timeZone,
      city: v.place?.city ?? null,
      region: v.place?.region || null,
      country: v.place?.country || null,
      latitude: v.place?.latitude ?? null,
      longitude: v.place?.longitude ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orgId)

  if (error) {
    if (missingColumn(error)) {
      // The profile columns aren't in this database yet: save what it can hold.
      const { error: nameError } = await supabase.from("org").update({ org_name: v.name }).eq("id", orgId)
      if (nameError) return { ok: false, error: describeDbError(nameError).message }
      const { error: tzError } = await supabase.from("payment_settings").update({ timezone: v.timeZone }).eq("org_id", orgId)
      if (tzError) return { ok: false, error: describeDbError(tzError).message }
      revalidatePath("/", "layout")
      return { ok: true }
    }
    return { ok: false, error: describeDbError(error).message }
  }

  const { error: tzError } = await supabase.from("payment_settings").update({ timezone: v.timeZone }).eq("org_id", orgId)
  if (tzError) return { ok: false, error: `Saved, but payment settings kept their old time zone. Try saving again.` }

  revalidatePath("/", "layout")
  return { ok: true }
}

/** City search for the location picker (Open-Meteo geocoding; only the typed text is sent). */
export async function searchOrgPlaces(query: string): Promise<GeoPlace[]> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.isOrgAdmin) return []
  return searchOpenMeteo(String(query ?? ""))
}
