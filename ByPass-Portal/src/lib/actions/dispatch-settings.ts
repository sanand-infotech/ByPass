"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describeDbError, isMissingTableError } from "@/lib/api/db-errors"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { parsePoint } from "@/lib/trips/suggestions"

const minutes = (max: number) => z.number().int("Use whole minutes").min(0).max(max)

const dispatchSettingsSchema = z.object({
  lateAfterMinutes: minutes(240),
  pickupCalc: z.enum(["fixed", "distance", "driver"]),
  pickupLeadMinutes: minutes(600),
  arriveEarlyMinutes: minutes(240),
  garageAddress: z.string().trim().max(300).nullable().transform((v) => v || null),
  garagePoint: z
    .string()
    .trim()
    .refine((v) => parsePoint(v) != null, "Pick the garage on the map")
    .nullable(),
  averageSpeedMph: z.number().positive("Speed must be above 0").max(120),
  returnAfterMinutes: minutes(1440),
  willCallOffsetMinutes: minutes(240),
  autoCancelReturnOnNoShow: z.boolean(),
  defaultBaseRate: z.number().min(0).max(100000),
  defaultPerMileRate: z.number().min(0).max(10000),
  serviceLevels: z.record(
    z.enum(["amb", "wch", "str", "brk"]),
    z.object({ load: minutes(120), unload: minutes(120) })
  ),
  billingNpi: z
    .string()
    .trim()
    .regex(/^(\d{10})?$/, "The NPI is 10 digits")
    .nullable()
    .transform((v) => v || null),
  billingTaxId: z
    .string()
    .trim()
    .regex(/^(\d{2}-?\d{7})?$/, "The tax ID looks like 12-3456789")
    .nullable()
    .transform((v) => v || null),
  billingAddress: z
    .object({
      street: z.string().trim().max(55),
      city: z.string().trim().max(30),
      state: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^([A-Z]{2})?$/, "Use the two-letter state code"),
      zipcode: z.string().trim().regex(/^(\d{5}(-?\d{4})?)?$/, "The ZIP code is 5 or 9 digits"),
      phone: z.string().trim().max(20),
    })
    .nullable()
    .transform((a) => (a && Object.values(a).some(Boolean) ? a : null)),
})

export type DispatchSettingsValues = z.input<typeof dispatchSettingsSchema>

/** Saves the org's scheduling rules and default rates. Org admins only: they apply to everyone. */
export async function saveDispatchSettingsAction(raw: DispatchSettingsValues): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canEdit(user, "rules")) return { ok: false, error: "You don't have permission to change dispatch rules." }
  const parsed = dispatchSettingsSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the values." }
  const v = parsed.data

  const supabase = await createClient()
  const row: Record<string, unknown> = {
    org_id: user.orgId,
    late_after_minutes: v.lateAfterMinutes,
    pickup_calc: v.pickupCalc,
    pickup_lead_minutes: v.pickupLeadMinutes,
    arrive_early_minutes: v.arriveEarlyMinutes,
    garage_address: v.garagePoint ? v.garageAddress : null,
    garage_latlong: v.garagePoint,
    average_speed_mph: v.averageSpeedMph,
    return_after_minutes: v.returnAfterMinutes,
    will_call_offset_minutes: v.willCallOffsetMinutes,
    auto_cancel_return_on_no_show: v.autoCancelReturnOnNoShow,
    default_base_rate: v.defaultBaseRate,
    default_per_mile_rate: v.defaultPerMileRate,
    service_levels: v.serviceLevels,
    billing_npi: v.billingNpi,
    billing_tax_id: v.billingTaxId,
    billing_address: v.billingAddress,
    updated_at: new Date().toISOString(),
    updated_by: user.id,
  }
  let { error } = await supabase.from("dispatch_settings").upsert(row as never, { onConflict: "org_id" })
  // The closest-driver settings need migration 20261223000100: without it, save the rest unless they are in use.
  if (error && ["arrive_early_minutes", "garage_address", "garage_latlong"].includes(missingColumn(error) ?? "")) {
    if (v.pickupCalc === "driver" || v.garagePoint) {
      return { ok: false, error: "Closest driver and the garage aren't enabled in this database yet (migration not applied)." }
    }
    delete row.arrive_early_minutes
    delete row.garage_address
    delete row.garage_latlong
    ;({ error } = await supabase.from("dispatch_settings").upsert(row as never, { onConflict: "org_id" }))
  }
  // Levels of service and claim identifiers come in a later migration: save the rest without them.
  if (error && ["service_levels", "billing_npi", "billing_tax_id", "billing_address"].includes(missingColumn(error) ?? "")) {
    delete row.service_levels
    delete row.billing_npi
    delete row.billing_tax_id
    delete row.billing_address
    ;({ error } = await supabase.from("dispatch_settings").upsert(row as never, { onConflict: "org_id" }))
  }
  if (error) {
    return {
      ok: false,
      error: isMissingTableError(error) ? "Dispatch rules aren't enabled in this database yet (migration not applied)." : describeDbError(error).message,
    }
  }
  revalidatePath("/dispatch-rules")
  revalidatePath("/schedule")
  revalidatePath("/home")
  return { ok: true }
}
