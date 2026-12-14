import "server-only"

import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"

export type FundingSourceItem = {
  id: number
  createdAt: string
  name: string
  orgName: string | null
  contactPerson: string | null
  contactNumber: string | null
  email: string | null
  comment: string | null
  isActive: boolean
  /** Billing rules (null / false when the columns don't exist on this database yet). */
  requiresAuthorization: boolean
  baseRate: number | null
  perMileRate: number | null
  copay: number | null
  lockChargesAfterBilled: boolean
  rulesEnabled: boolean
  /** EDI payer ID for claim files; null when unset or the column is missing. */
  payerId: string | null
  payerIdEnabled: boolean
}

export async function getFundingSources(orgId: number): Promise<FundingSourceItem[]> {
  const supabase = await createClient()

  const { data, missing } = await selectWithOptionalColumns<{
    id: number
    created_at: string
    name: string | null
    org_name: string | null
    contact_person: string | null
    contact_number: string | null
    email: string | null
    comment: string | null
    is_active: boolean | null
    requires_authorization?: boolean
    base_rate?: number | string | null
    per_mile_rate?: number | string | null
    copay?: number | string | null
    lock_charges_after_billed?: boolean
    payer_id?: string | null
  }>(
    (columns) => supabase.from("funding_sources").select(columns).eq("org_id", orgId).order("name", { ascending: true }),
    ["id", "created_at", "name", "org_name", "contact_person", "contact_number", "email", "comment", "is_active"],
    ["requires_authorization", "base_rate", "per_mile_rate", "copay", "lock_charges_after_billed", "payer_id"]
  )
  const num = (v: unknown) => (v == null || v === "" ? null : Number(v))

  return (data ?? []).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    name: r.name ?? "",
    orgName: r.org_name,
    contactPerson: r.contact_person,
    contactNumber: r.contact_number,
    email: r.email,
    comment: r.comment,
    isActive: r.is_active !== false,
    requiresAuthorization: r.requires_authorization === true,
    baseRate: num(r.base_rate),
    perMileRate: num(r.per_mile_rate),
    copay: num(r.copay),
    lockChargesAfterBilled: r.lock_charges_after_billed === true,
    rulesEnabled: !missing.some((c) => c !== "payer_id"),
    payerId: r.payer_id?.trim() || null,
    payerIdEnabled: !missing.includes("payer_id"),
  }))
}
