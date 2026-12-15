"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { getCurrentUserResult } from "@/lib/auth/current-user"
import { CURRENCIES, DISTANCE_UNITS } from "@/lib/metrics/units"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { createClient } from "@/lib/supabase/server"
import { describeDbError } from "@/lib/api/db-errors"

const schema = z.object({
  distanceUnit: z.enum(DISTANCE_UNITS),
  currency: z.enum(CURRENCIES),
})

export type OrgMetricsInput = z.input<typeof schema>

/**
 * Saves how the org shows distances and money (payment_settings). Org admins only.
 * Stored distances and amounts are not rewritten: miles stay miles in the database and the
 * unit is applied when showing or entering them; a new currency relabels amounts.
 */
export async function saveOrgMetrics(raw: OrgMetricsInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) return { ok: false, error: "Not authorized" }
  if (!auth.user.isOrgAdmin) return { ok: false, error: "Only the organization owner can change metrics and currency." }

  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: "Choose a supported distance unit and currency." }
  const { distanceUnit, currency } = parsed.data
  const orgId = auth.user.orgId

  const supabase = await createClient()
  const { data: existing, error: readError } = await supabase
    .from("payment_settings")
    .select("id")
    .eq("org_id", orgId)
    .limit(1)
    .maybeSingle()
  if (readError) return { ok: false, error: "Couldn't load the current settings. Try again." }

  const write = (payload: Record<string, unknown>) =>
    existing
      ? supabase.from("payment_settings").update(payload as never).eq("id", existing.id).eq("org_id", orgId)
      : supabase.from("payment_settings").insert({ ...payload, org_id: orgId } as never)

  let { error } = await write({ currency, distance_unit: distanceUnit })
  if (error && missingColumn(error) === "distance_unit") {
    // Database without migration 20261215000100: only miles are possible.
    if (distanceUnit !== "mile") {
      return {
        ok: false,
        error: "Kilometres need the database update 20261215000100 (org metrics). Currency can still be changed with miles.",
      }
    }
    ;({ error } = await write({ currency }))
  }
  if (error) return { ok: false, error: describeDbError(error).message }

  revalidatePath("/", "layout")
  return { ok: true }
}
