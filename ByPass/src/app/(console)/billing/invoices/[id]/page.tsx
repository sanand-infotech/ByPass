import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ByPassLogo } from "@/components/brand"
import { ActionForm, PrintButton, SubmitButton } from "@/components/forms"
import { Badge, Card, Field, Input, Notice } from "@/components/ui"
import { dateTime, inr, invoiceStatusLabel, longDate, monthLabel } from "@/lib/format"
import { portal, type Invoice } from "@/lib/portal"
import { setInvoiceStatus } from "../../../billing-actions"

export const metadata: Metadata = { title: "Invoice" }

/** Sanand's own details for the invoice header, from the console's environment. */
function supplier() {
  return {
    name: process.env.BYPASS_INVOICE_FROM_NAME?.trim() || null,
    address: process.env.BYPASS_INVOICE_FROM_ADDRESS?.trim() || null,
    gstin: process.env.BYPASS_INVOICE_FROM_GSTIN?.trim() || null,
  }
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) notFound()
  const res = await portal<Invoice>(`/billing/invoices/${id}`)
  if (!res.ok && res.status === 404) notFound()
  if (!res.ok) return <Notice tone="error">{res.error}</Notice>
  const i = res.data
  const from = supplier()
  const lines = [
    { label: `Platform fee · ${monthLabel(i.periodStart.slice(0, 7))}`, qty: "1", rate: inr(i.monthlyFee), amount: i.monthlyFee },
    {
      label: i.includedTrips
        ? `Completed trips beyond the ${i.includedTrips} included (${i.tripCount} in total)`
        : "Completed trips",
      qty: String(i.billableTrips),
      rate: inr(i.perTripFee),
      amount: i.tripAmount,
    },
  ].filter((l) => l.amount > 0 || l.qty !== "0")

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/billing" className="text-sm text-primary hover:underline">← Billing</Link>
        <PrintButton />
      </div>

      <Card className="grid gap-6 p-6 md:p-8 print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-2">
            <ByPassLogo />
            <div className="text-sm text-muted">
              <p className="font-medium text-ink">{from.name ?? "Sanand · ByPass platform"}</p>
              {from.address ? <p className="whitespace-pre-line">{from.address}</p> : null}
              {from.gstin ? <p>GSTIN: {from.gstin}</p> : null}
            </div>
          </div>
          <div className="text-right">
            {/* A GST tax invoice must carry the supplier's GSTIN; without it this is a plain invoice. */}
            <p className="text-2xl font-bold">{from.gstin ? "Tax invoice" : "Invoice"}</p>
            <p className="font-mono">{i.number}</p>
            <div className="mt-1">
              <Badge tone={i.status === "paid" ? "done" : i.status === "void" ? "neutral" : "amber"}>{invoiceStatusLabel(i.status)}</Badge>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="text-sm">
            <p className="text-xs font-bold tracking-wider text-muted uppercase">Bill to</p>
            <p className="font-semibold">{i.billTo.name ?? i.orgName}</p>
            {i.billTo.address ? <p className="whitespace-pre-line">{i.billTo.address}</p> : null}
            {i.billTo.city ? <p>{i.billTo.city}</p> : null}
            {i.billTo.gstin ? <p>GSTIN: {i.billTo.gstin}</p> : null}
            {i.billTo.email ? <p>{i.billTo.email}</p> : null}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:justify-self-end">
            <dt className="text-muted">Issued</dt>
            <dd>{longDate(i.issuedAt)}</dd>
            <dt className="text-muted">Period</dt>
            <dd>
              {longDate(i.periodStart)} – {longDate(i.periodEnd)}
            </dd>
            <dt className="text-muted">Due</dt>
            <dd>{longDate(i.dueDate)}</dd>
            {i.paidAt ? (
              <>
                <dt className="text-muted">Paid</dt>
                <dd>
                  {dateTime(i.paidAt)}
                  {i.paymentReference ? ` · ${i.paymentReference}` : ""}
                </dd>
              </>
            ) : null}
          </dl>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="border-b border-line text-left text-xs text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Description</th>
                <th className="py-2 pr-3 text-right">Qty</th>
                <th className="py-2 pr-3 text-right">Rate</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.map((l) => (
                <tr key={l.label}>
                  <td className="py-2 pr-3">{l.label}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{l.qty}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{l.rate}</td>
                  <td className="py-2 text-right tabular-nums">{inr(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-right">
              <tr>
                <td colSpan={3} className="pt-3 pr-3 text-muted">Subtotal</td>
                <td className="pt-3 tabular-nums">{inr(i.subtotal)}</td>
              </tr>
              <tr>
                <td colSpan={3} className="pr-3 text-muted">GST {i.taxPercent}%</td>
                <td className="tabular-nums">{inr(i.taxAmount)}</td>
              </tr>
              <tr className="text-base font-bold">
                <td colSpan={3} className="pt-2 pr-3">Total ({i.currency})</td>
                <td className="pt-2 tabular-nums">{inr(i.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {i.notes ? <p className="text-sm text-muted">Note: {i.notes}</p> : null}
      </Card>

      <div className="grid gap-4 md:grid-cols-2 print:hidden">
        {i.status === "issued" ? (
          <>
            <Card>
              <ActionForm action={setInvoiceStatus}>
                <input type="hidden" name="invoiceId" value={i.id} />
                <input type="hidden" name="status" value="paid" />
                <Field label="Payment reference (UTR, cheque no.)">
                  <Input name="reference" maxLength={120} />
                </Field>
                <div>
                  <SubmitButton pendingLabel="Saving…">Mark paid</SubmitButton>
                </div>
              </ActionForm>
            </Card>
            <Card>
              <ActionForm action={setInvoiceStatus}>
                <input type="hidden" name="invoiceId" value={i.id} />
                <input type="hidden" name="status" value="void" />
                <p className="text-sm text-muted">Void a wrong invoice, then issue the month again from Billing to replace it.</p>
                <div>
                  <SubmitButton variant="danger" pendingLabel="Voiding…">Void invoice</SubmitButton>
                </div>
              </ActionForm>
            </Card>
          </>
        ) : null}
        {i.status === "paid" ? (
          <Card>
            <ActionForm action={setInvoiceStatus}>
              <input type="hidden" name="invoiceId" value={i.id} />
              <input type="hidden" name="status" value="issued" />
              <p className="text-sm text-muted">Marked paid by mistake? Mark it unpaid again.</p>
              <div>
                <SubmitButton variant="outline" pendingLabel="Saving…">Mark unpaid</SubmitButton>
              </div>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </div>
  )
}
