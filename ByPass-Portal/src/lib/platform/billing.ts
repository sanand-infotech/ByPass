import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { addDays, computeInvoiceAmounts, invoiceNumber, monthPeriod, type InvoiceAmounts } from "@/lib/platform/billing-math"
import { todayIsoInZone } from "@/lib/platform/dates"
import { logPlatformAction, type Actor, type MutationResult } from "@/lib/platform/org-admin"
import type { Database, OrgInvoiceStatus, OrgInvoicesRow, OrgStatus } from "@/lib/supabase/database.types"

/**
 * What Sanand charges each organisation: a plan per organisation, and one invoice per organisation
 * per month, counted from the trips completed that month. Amounts are worked out here on the server
 * and copied onto the invoice, so editing a plan later never changes an invoice already issued.
 */

type Admin = SupabaseClient<Database>

const PLATFORM_ZONE = "Asia/Kolkata"
/** Trips that count as done for billing. */
const BILLABLE_STATUSES = ["droppedOff", "completed"]

export type BillingPlan = {
  orgId: number
  configured: boolean
  currency: string
  monthlyFee: number
  perTripFee: number
  includedTrips: number
  taxPercent: number
  paymentTermsDays: number
  billingEmail: string | null
  gstin: string | null
  billingAddress: string | null
  notes: string | null
  updatedAt: string | null
}

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0

function defaultPlan(orgId: number): BillingPlan {
  return {
    orgId,
    configured: false,
    currency: "INR",
    monthlyFee: 0,
    perTripFee: 0,
    includedTrips: 0,
    taxPercent: 18,
    paymentTermsDays: 15,
    billingEmail: null,
    gstin: null,
    billingAddress: null,
    notes: null,
    updatedAt: null,
  }
}

function toPlan(r: Database["public"]["Tables"]["org_billing_plans"]["Row"]): BillingPlan {
  return {
    orgId: r.org_id,
    configured: true,
    currency: r.currency,
    monthlyFee: num(r.monthly_fee),
    perTripFee: num(r.per_trip_fee),
    includedTrips: r.included_trips,
    taxPercent: num(r.tax_percent),
    paymentTermsDays: r.payment_terms_days,
    billingEmail: r.billing_email,
    gstin: r.gstin,
    billingAddress: r.billing_address,
    notes: r.notes,
    updatedAt: r.updated_at,
  }
}

export async function getBillingPlan(admin: Admin, orgId: number): Promise<BillingPlan> {
  const { data, error } = await admin.from("org_billing_plans").select("*").eq("org_id", orgId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toPlan(data) : defaultPlan(orgId)
}

const money = z.coerce.number().min(0, "Amounts can't be negative").max(100_000_000)
const blankToNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null)

export const billingPlanSchema = z.object({
  monthlyFee: money,
  perTripFee: money,
  includedTrips: z.coerce.number().int("Whole trips only").min(0).max(10_000_000),
  taxPercent: z.coerce.number().min(0).max(100),
  paymentTermsDays: z.coerce.number().int().min(0).max(120),
  billingEmail: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => v || null)
    .refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid billing email"),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .nullable()
    .optional()
    .transform((v) => v || null)
    .refine((v) => !v || /^[0-9]{2}[A-Z0-9]{13}$/.test(v), "A GSTIN has 15 characters, starting with the 2-digit state code"),
  billingAddress: blankToNull(500),
  notes: blankToNull(1000),
})

export async function saveBillingPlan(admin: Admin, orgId: number, input: unknown, actor: Actor): Promise<MutationResult<BillingPlan>> {
  const parsed = billingPlanSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the plan." }
  const { data: org } = await admin.from("org").select("id").eq("id", orgId).maybeSingle()
  if (!org) return { ok: false, error: "Organisation not found.", status: 404 }
  const v = parsed.data
  const { data, error } = await admin
    .from("org_billing_plans")
    .upsert(
      {
        org_id: orgId,
        currency: "INR",
        monthly_fee: v.monthlyFee,
        per_trip_fee: v.perTripFee,
        included_trips: v.includedTrips,
        tax_percent: v.taxPercent,
        payment_terms_days: v.paymentTermsDays,
        billing_email: v.billingEmail,
        gstin: v.gstin,
        billing_address: v.billingAddress,
        notes: v.notes,
        updated_at: new Date().toISOString(),
        updated_by: actor.authUserId,
      } as never,
      { onConflict: "org_id" }
    )
    .select("*")
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? "Could not save the plan." }
  await logPlatformAction(admin, actor, orgId, "billing.plan_saved", {
    monthlyFee: v.monthlyFee,
    perTripFee: v.perTripFee,
    includedTrips: v.includedTrips,
    taxPercent: v.taxPercent,
  })
  return { ok: true, data: toPlan(data) }
}

// ------------------------------------------------------------------ monthly run

async function completedTrips(admin: Admin, orgId: number, start: string, end: string): Promise<number> {
  const { count, error } = await admin
    .from("trips")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .gte("appointment_date", start)
    .lte("appointment_date", end)
    .in("trip_status", BILLABLE_STATUSES as never)
  if (error) throw new Error(error.message)
  return count ?? 0
}

export type BillingPreviewRow = {
  orgId: number
  orgName: string
  orgStatus: OrgStatus
  planConfigured: boolean
  amounts: InvoiceAmounts
  existingInvoice: { id: number; number: string; status: OrgInvoiceStatus; total: number } | null
}

export type BillingPreview = { month: string; start: string; end: string; rows: BillingPreviewRow[] }

export async function previewMonth(admin: Admin, month: string): Promise<MutationResult<BillingPreview>> {
  const period = monthPeriod(month)
  if (!period) return { ok: false, error: "Choose a month (YYYY-MM)." }

  const [{ data: orgs, error }, { data: plans }, { data: invoices }] = await Promise.all([
    admin.from("org").select("id, org_name, status").neq("status", "deleted").order("org_name"),
    admin.from("org_billing_plans").select("*"),
    admin
      .from("org_invoices")
      .select("id, org_id, invoice_number, status, total")
      .eq("period_start", period.start)
      .eq("period_end", period.end)
      .neq("status", "void"),
  ])
  if (error) return { ok: false, error: error.message }
  const planBy = new Map((plans ?? []).map((p) => [p.org_id, toPlan(p)]))
  const invoiceBy = new Map((invoices ?? []).map((i) => [i.org_id, i]))

  const rows = await Promise.all(
    (orgs ?? []).map(async (o): Promise<BillingPreviewRow> => {
      const plan = planBy.get(o.id) ?? defaultPlan(o.id)
      const invoice = invoiceBy.get(o.id)
      const trips = await completedTrips(admin, o.id, period.start, period.end)
      return {
        orgId: o.id,
        orgName: o.org_name ?? `Organisation #${o.id}`,
        orgStatus: (o.status as OrgStatus | undefined) ?? "active",
        planConfigured: plan.configured,
        amounts: computeInvoiceAmounts(plan, trips),
        existingInvoice: invoice
          ? { id: invoice.id, number: invoice.invoice_number, status: invoice.status, total: num(invoice.total) }
          : null,
      }
    })
  )
  return { ok: true, data: { month, ...period, rows } }
}

export const generateSchema = z.object({
  month: z.string(),
  orgIds: z.array(z.number().int().positive()).max(1000).optional(),
})

export type GenerateResult = {
  created: { orgId: number; orgName: string; invoiceId: number; number: string; total: number }[]
  skipped: { orgId: number; orgName: string; reason: string }[]
}

/** One invoice per organisation for the month; organisations already invoiced, or with nothing to bill, are skipped. */
export async function generateInvoices(admin: Admin, input: unknown, actor: Actor): Promise<MutationResult<GenerateResult>> {
  const parsed = generateSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Choose a month." }
  const preview = await previewMonth(admin, parsed.data.month)
  if (!preview.ok) return preview
  const { start, end, month } = preview.data
  const wanted = parsed.data.orgIds ? new Set(parsed.data.orgIds) : null
  const today = todayIsoInZone(PLATFORM_ZONE)

  const result: GenerateResult = { created: [], skipped: [] }
  for (const row of preview.data.rows) {
    if (wanted && !wanted.has(row.orgId)) continue
    const skip = (reason: string) => result.skipped.push({ orgId: row.orgId, orgName: row.orgName, reason })
    if (row.existingInvoice) {
      skip(`Already invoiced (${row.existingInvoice.number})`)
      continue
    }
    if (!row.planConfigured) {
      skip("No billing plan")
      continue
    }
    if (row.amounts.total <= 0) {
      skip("Nothing to bill")
      continue
    }

    const [plan, { count: earlier }, { data: org }] = await Promise.all([
      getBillingPlan(admin, row.orgId),
      admin
        .from("org_invoices")
        .select("id", { count: "exact", head: true })
        .eq("org_id", row.orgId)
        .eq("period_start", start)
        .eq("period_end", end),
      admin.from("org").select("org_name, city").eq("id", row.orgId).maybeSingle(),
    ])
    const a = row.amounts
    const number = invoiceNumber(row.orgId, month, (earlier ?? 0) + 1)
    const { data, error } = await admin
      .from("org_invoices")
      .insert({
        org_id: row.orgId,
        invoice_number: number,
        period_start: start,
        period_end: end,
        currency: plan.currency,
        trip_count: a.tripCount,
        included_trips: a.includedTrips,
        billable_trips: a.billableTrips,
        monthly_fee: a.monthlyFee,
        per_trip_fee: a.perTripFee,
        trip_amount: a.tripAmount,
        subtotal: a.subtotal,
        tax_percent: a.taxPercent,
        tax_amount: a.taxAmount,
        total: a.total,
        status: "issued",
        due_date: addDays(today, plan.paymentTermsDays),
        bill_to: {
          name: org?.org_name ?? row.orgName,
          city: org?.city ?? null,
          email: plan.billingEmail,
          gstin: plan.gstin,
          address: plan.billingAddress,
        },
        created_by: actor.authUserId,
      } as never)
      .select("id")
      .single()
    if (error || !data) {
      // A second run at the same moment made it first (unique per period): report, don't fail the batch.
      skip(error?.code === "23505" ? "Already invoiced" : (error?.message ?? "Could not create the invoice"))
      continue
    }
    result.created.push({ orgId: row.orgId, orgName: row.orgName, invoiceId: data.id, number, total: a.total })
    await logPlatformAction(admin, actor, row.orgId, "billing.invoice_issued", { number, total: a.total, month })
  }
  return { ok: true, data: result }
}

// ------------------------------------------------------------------ invoices

export type InvoiceView = {
  id: number
  number: string
  orgId: number
  orgName: string
  periodStart: string
  periodEnd: string
  currency: string
  tripCount: number
  includedTrips: number
  billableTrips: number
  monthlyFee: number
  perTripFee: number
  tripAmount: number
  subtotal: number
  taxPercent: number
  taxAmount: number
  total: number
  status: OrgInvoiceStatus
  issuedAt: string
  dueDate: string | null
  paidAt: string | null
  paymentReference: string | null
  notes: string | null
  billTo: { name?: string | null; city?: string | null; email?: string | null; gstin?: string | null; address?: string | null }
}

function toInvoice(r: OrgInvoicesRow, orgName: string | null): InvoiceView {
  return {
    id: r.id,
    number: r.invoice_number,
    orgId: r.org_id,
    orgName: orgName ?? (r.bill_to?.name as string | undefined) ?? `Organisation #${r.org_id}`,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    currency: r.currency,
    tripCount: r.trip_count,
    includedTrips: r.included_trips,
    billableTrips: r.billable_trips,
    monthlyFee: num(r.monthly_fee),
    perTripFee: num(r.per_trip_fee),
    tripAmount: num(r.trip_amount),
    subtotal: num(r.subtotal),
    taxPercent: num(r.tax_percent),
    taxAmount: num(r.tax_amount),
    total: num(r.total),
    status: r.status,
    issuedAt: r.created_at,
    dueDate: r.due_date,
    paidAt: r.paid_at,
    paymentReference: r.payment_reference,
    notes: r.notes,
    billTo: (r.bill_to ?? {}) as InvoiceView["billTo"],
  }
}

export type InvoiceFilters = { status?: OrgInvoiceStatus; orgId?: number; month?: string }

export function parseInvoiceFilters(sp: URLSearchParams): InvoiceFilters {
  const status = sp.get("status")
  return {
    status: status === "issued" || status === "paid" || status === "void" ? status : undefined,
    orgId: Number(sp.get("orgId")) || undefined,
    month: monthPeriod(sp.get("month")) ? (sp.get("month") as string) : undefined,
  }
}

export async function listInvoices(admin: Admin, f: InvoiceFilters): Promise<{ items: InvoiceView[]; totals: Record<OrgInvoiceStatus, number> }> {
  let q = admin.from("org_invoices").select("*").order("period_start", { ascending: false }).order("id", { ascending: false }).limit(500)
  if (f.status) q = q.eq("status", f.status)
  if (f.orgId) q = q.eq("org_id", f.orgId)
  const period = monthPeriod(f.month)
  if (period) q = q.eq("period_start", period.start)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const rows = data ?? []
  const orgIds = [...new Set(rows.map((r) => r.org_id))]
  const { data: orgs } = orgIds.length ? await admin.from("org").select("id, org_name").in("id", orgIds) : { data: [] }
  const nameBy = new Map((orgs ?? []).map((o) => [o.id, o.org_name]))
  const items = rows.map((r) => toInvoice(r, nameBy.get(r.org_id) ?? null))
  const totals = { issued: 0, paid: 0, void: 0 } as Record<OrgInvoiceStatus, number>
  for (const i of items) totals[i.status] = Math.round((totals[i.status] + i.total) * 100) / 100
  return { items, totals }
}

export async function getInvoice(admin: Admin, id: number): Promise<InvoiceView | null> {
  const { data, error } = await admin.from("org_invoices").select("*").eq("id", id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const { data: org } = await admin.from("org").select("org_name").eq("id", data.org_id).maybeSingle()
  return toInvoice(data, org?.org_name ?? null)
}

export const invoiceStatusSchema = z.object({
  status: z.enum(["issued", "paid", "void"]),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
})

const INVOICE_MOVES: Record<OrgInvoiceStatus, OrgInvoiceStatus[]> = {
  issued: ["paid", "void"],
  paid: ["issued"],
  void: [],
}

/** Paid (with a reference), back to unpaid, or void. A void invoice stays void. */
export async function setInvoiceStatus(admin: Admin, id: number, input: unknown, actor: Actor): Promise<MutationResult<InvoiceView>> {
  const parsed = invoiceStatusSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Unknown status." }
  const invoice = await getInvoice(admin, id)
  if (!invoice) return { ok: false, error: "Invoice not found.", status: 404 }
  const next = parsed.data.status
  if (!INVOICE_MOVES[invoice.status].includes(next)) {
    return { ok: false, error: `A ${invoice.status} invoice can't be marked ${next}.`, status: 409 }
  }
  const patch: Record<string, unknown> = { status: next }
  if (next === "paid") {
    patch.paid_at = new Date().toISOString()
    patch.payment_reference = parsed.data.reference || null
  } else if (next === "issued") {
    patch.paid_at = null
    patch.payment_reference = null
  }
  if (parsed.data.note) patch.notes = parsed.data.note
  const { data, error } = await admin
    .from("org_invoices")
    .update(patch as never)
    .eq("id", id)
    .eq("status", invoice.status)
    .select("*")
    .maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: "This invoice changed just now. Reload and try again.", status: 409 }
  await logPlatformAction(admin, actor, invoice.orgId, `billing.invoice_${next}`, {
    number: invoice.number,
    reference: parsed.data.reference || null,
  })
  return { ok: true, data: toInvoice(data, invoice.orgName) }
}
