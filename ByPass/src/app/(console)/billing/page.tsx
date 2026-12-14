import type { Metadata } from "next"
import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, Button, Card, Empty, Field, Input, Notice, PageHeader, Stat } from "@/components/ui"
import { cn } from "@/lib/cn"
import { inr, invoiceStatusLabel, longDate, monthLabel, previousMonth, todayInIndia } from "@/lib/format"
import { portal, type BillingPreview, type Invoice, type InvoiceStatus } from "@/lib/portal"
import { generateInvoices } from "../billing-actions"

export const metadata: Metadata = { title: "Billing" }

const TABS: { id: InvoiceStatus | ""; label: string }[] = [
  { id: "issued", label: "Unpaid" },
  { id: "paid", label: "Paid" },
  { id: "void", label: "Void" },
  { id: "", label: "All" },
]

const tone = (s: InvoiceStatus) => (s === "paid" ? "done" : s === "void" ? "neutral" : "amber")

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ month?: string; status?: string }> }) {
  const sp = await searchParams
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? (sp.month as string) : previousMonth(todayInIndia())
  const tab = TABS.find((t) => t.id === sp.status)?.id ?? (sp.status === undefined ? "issued" : "")

  const [preview, invoices, all] = await Promise.all([
    portal<BillingPreview>(`/billing/preview?month=${month}`),
    portal<{ items: Invoice[] }>(`/billing/invoices${tab ? `?status=${tab}` : ""}`),
    portal<{ items: Invoice[]; totals: Record<InvoiceStatus, number> }>("/billing/invoices"),
  ])
  const rows = preview.ok ? preview.data.rows : []
  const toIssue = rows.filter((r) => !r.existingInvoice && r.planConfigured && r.amounts.total > 0)
  const unpaidCount = all.ok ? all.data.items.filter((i) => i.status === "issued").length : 0
  const today = todayInIndia()
  const overdue = all.ok ? all.data.items.filter((i) => i.status === "issued" && i.dueDate && i.dueDate < today).length : 0

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Billing"
        description="What Sanand charges each organisation. Set each organisation's plan on its page, then issue a month's invoices here."
      />

      {all.ok ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Unpaid" value={inr(all.data.totals.issued)} hint={`${unpaidCount} invoice${unpaidCount === 1 ? "" : "s"}`} />
          <Stat label="Overdue" value={overdue} hint="Unpaid past the due date" />
          <Stat label="Collected" value={inr(all.data.totals.paid)} hint="All paid invoices" />
        </div>
      ) : null}

      <Card className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold">Monthly run · {monthLabel(month)}</h2>
            <p className="text-sm text-muted">Completed trips (dropped off or completed) by appointment date.</p>
          </div>
          <form className="flex items-end gap-2" action="/billing">
            <Field label="Month">
              <Input type="month" name="month" defaultValue={month} />
            </Field>
            <Button type="submit" variant="outline">Show</Button>
          </form>
        </div>
        {!preview.ok ? <Notice tone="error">{preview.error}</Notice> : null}
        {preview.ok && rows.length === 0 ? <Empty>No organisations to bill.</Empty> : null}
        {rows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Organisation</th>
                  <th className="py-2 pr-3 text-right">Trips</th>
                  <th className="py-2 pr-3 text-right">Billable</th>
                  <th className="py-2 pr-3 text-right">Subtotal</th>
                  <th className="py-2 pr-3 text-right">GST</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.orgId}>
                    <td className="py-2 pr-3">
                      <Link className="text-primary hover:underline" href={`/organizations/${r.orgId}`}>{r.orgName}</Link>
                      {r.orgStatus !== "active" ? <span className="ml-1 text-xs text-muted">({r.orgStatus})</span> : null}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{r.amounts.tripCount}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{r.amounts.billableTrips}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(r.amounts.subtotal)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(r.amounts.taxAmount)}</td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">{inr(r.amounts.total)}</td>
                    <td className="py-2">
                      {r.existingInvoice ? (
                        <Link className="font-mono text-xs text-primary hover:underline" href={`/billing/invoices/${r.existingInvoice.id}`}>
                          {r.existingInvoice.number}
                        </Link>
                      ) : !r.planConfigured ? (
                        <Link className="text-xs text-bad hover:underline" href={`/organizations/${r.orgId}`}>Set a plan</Link>
                      ) : r.amounts.total <= 0 ? (
                        <span className="text-xs text-muted">Nothing to bill</span>
                      ) : (
                        <span className="text-xs text-muted">Ready</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <ActionForm action={generateInvoices}>
          <input type="hidden" name="month" value={month} />
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton pendingLabel="Issuing…">
              Issue {toIssue.length} invoice{toIssue.length === 1 ? "" : "s"} for {monthLabel(month)}
            </SubmitButton>
            <span className="text-xs text-muted">Organisations already invoiced for this month are skipped.</span>
          </div>
        </ActionForm>
      </Card>

      <Card className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Invoices</h2>
          <nav className="flex flex-wrap gap-2" aria-label="Invoice status">
            {TABS.map((t) => (
              <Link
                key={t.id || "all"}
                href={`/billing?month=${month}&status=${t.id}`}
                aria-current={tab === t.id ? "page" : undefined}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm",
                  tab === t.id ? "border-primary bg-primary text-white" : "border-line bg-white hover:bg-canvas"
                )}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>
        {!invoices.ok ? <Notice tone="error">{invoices.error}</Notice> : null}
        {invoices.ok && invoices.data.items.length === 0 ? <Empty>No invoices here.</Empty> : null}
        {invoices.ok && invoices.data.items.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Invoice</th>
                  <th className="py-2 pr-3">Organisation</th>
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3">Due</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {invoices.data.items.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2 pr-3">
                      <Link className="font-mono text-primary hover:underline" href={`/billing/invoices/${i.id}`}>{i.number}</Link>
                    </td>
                    <td className="py-2 pr-3">{i.orgName}</td>
                    <td className="py-2 pr-3">{monthLabel(i.periodStart.slice(0, 7))}</td>
                    <td className={cn("py-2 pr-3", i.status === "issued" && i.dueDate && i.dueDate < today && "font-semibold text-bad")}>
                      {longDate(i.dueDate)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(i.total)}</td>
                    <td className="py-2">
                      <Badge tone={tone(i.status)}>{invoiceStatusLabel(i.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  )
}
