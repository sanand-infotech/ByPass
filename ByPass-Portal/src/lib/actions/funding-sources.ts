"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { getCurrentUserResult } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { describeDbError } from "@/lib/api/db-errors"
import { hasStandardSource, STANDARD_FUNDING_SOURCES, type StandardSourceKey } from "@/lib/billing/standard-sources"

const RULE_COLUMNS = ["requires_authorization", "base_rate", "per_mile_rate", "copay", "lock_charges_after_billed"]
const rate = z.number().min(0, "Rates can't be negative").max(100000).nullable().optional().default(null)

const fundingSourceSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  orgName: z.string().trim().max(120).optional().default(""),
  contactPerson: z.string().trim().max(120).optional().default(""),
  contactNumber: z.string().trim().max(40).optional().default(""),
  email: z
    .string()
    .trim()
    .email("Enter a valid email")
    .or(z.literal(""))
    .optional()
    .default(""),
  comment: z.string().trim().max(500).optional().default(""),
  isActive: z.boolean().default(true),
  requiresAuthorization: z.boolean().optional().default(false),
  baseRate: rate,
  perMileRate: rate,
  copay: rate,
  lockChargesAfterBilled: z.boolean().optional().default(false),
  payerId: z
    .string()
    .trim()
    .max(80)
    .regex(/^[A-Za-z0-9-]*$/, "The payer ID is letters, digits and dashes")
    .optional()
    .default(""),
})

export type FundingSourceFormValues = z.input<typeof fundingSourceSchema>

export async function upsertFundingSource(
  id: number | null,
  raw: FundingSourceFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) {
    return { ok: false, error: "Not authorized" }
  }
  if (!canEdit(auth.user, "billing")) {
    return { ok: false, error: "You don't have permission to manage contractor sources." }
  }

  const parsed = fundingSourceSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  }

  const v = parsed.data
  const supabase = await createClient()

  const payload = {
    name: v.name,
    org_name: v.orgName || null,
    contact_person: v.contactPerson || null,
    contact_number: v.contactNumber || null,
    email: v.email || null,
    comment: v.comment || null,
    is_active: v.isActive,
    requires_authorization: v.requiresAuthorization,
    base_rate: v.baseRate,
    per_mile_rate: v.perMileRate,
    copay: v.copay,
    lock_charges_after_billed: v.lockChargesAfterBilled,
    payer_id: v.payerId || null,
  }
  const orgId = auth.user.orgId
  const write = (p: Record<string, unknown>) =>
    id == null
      ? supabase.from("funding_sources").insert({ ...p, org_id: orgId } as never)
      : supabase.from("funding_sources").update(p as never).eq("id", id).eq("org_id", orgId)

  const row: Record<string, unknown> = { ...payload }
  let { error } = await write(row)
  // An older database: the payer ID comes in a later migration than the billing
  // rules; without the rules, save the contact details alone.
  if (error && missingColumn(error) === "payer_id") {
    delete row.payer_id
    ;({ error } = await write(row))
  }
  if (error && RULE_COLUMNS.includes(missingColumn(error) ?? "")) {
    for (const c of [...RULE_COLUMNS, "payer_id"]) delete row[c]
    ;({ error } = await write(row))
  }
  if (error) return { ok: false, error: describeDbError(error).message }

  revalidatePath("/contractor-sources")
  return { ok: true }
}

/**
 * One-click "Add Company Paid" / "Add Private Pay" from the trip form. Creates the source for the
 * signed-in user's organization unless one by that name already exists (then returns it).
 */
export async function addStandardFundingSource(
  key: StandardSourceKey
): Promise<{ ok: true; source: { id: number; name: string; requiresAuthorization: boolean } } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) return { ok: false, error: "Not authorized" }
  if (!canEdit(auth.user, "billing")) {
    return { ok: false, error: "Ask an admin to add it under Contractor sources: you can't manage funding sources." }
  }
  const standard = STANDARD_FUNDING_SOURCES.find((s) => s.key === key)
  if (!standard) return { ok: false, error: "Unknown funding source." }

  const orgId = auth.user.orgId
  const supabase = await createClient()
  const { data: existing, error: readError } = await supabase
    .from("funding_sources")
    .select("id, name, requires_authorization")
    .eq("org_id", orgId)
  if (readError) return { ok: false, error: describeDbError(readError).message }
  const match = ((existing ?? []) as Array<{ id: number; name: string | null; requires_authorization: boolean | null }>).find(
    (r) => hasStandardSource([r.name], key)
  )
  if (match) {
    return { ok: true, source: { id: match.id, name: match.name ?? standard.name, requiresAuthorization: Boolean(match.requires_authorization) } }
  }

  const { data, error } = await supabase
    .from("funding_sources")
    .insert({
      org_id: orgId,
      name: standard.name,
      is_active: true,
      requires_authorization: standard.requiresAuthorization,
      comment: standard.comment,
    } as never)
    .select("id, name, requires_authorization")
    .single()
  if (error || !data) return { ok: false, error: error ? describeDbError(error).message : "Could not add the funding source." }

  revalidatePath("/contractor-sources")
  const row = data as { id: number; name: string | null; requires_authorization: boolean | null }
  return { ok: true, source: { id: row.id, name: row.name ?? standard.name, requiresAuthorization: Boolean(row.requires_authorization) } }
}
