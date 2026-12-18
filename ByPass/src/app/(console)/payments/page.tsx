import type { Metadata } from "next"
import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, Button, Card, Empty, Input, Notice, PageHeader, Select } from "@/components/ui"
import { cn } from "@/lib/cn"
import { dateTime, inr } from "@/lib/format"
import { portal, type MobilityPayment, type PaymentStatus } from "@/lib/portal"

import { setPaymentStatus } from "../mobility-actions"

export const metadata: Metadata = { title: "Payments" }

const TABS: { id: PaymentStatus | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "due", label: "Due" },
  { id: "collected", label: "Paid" },
  { id: "disputed", label: "Disputed" },
  { id: "refunded", label: "Refunded" },
  { id: "waived", label: "Waived" },
]

const STATUS: Record<PaymentStatus, { label: string; tone: "neutral" | "active" | "done" | "bad" | "amber" }> = {
  due: { label: "Due", tone: "amber" },
  collected: { label: "Paid", tone: "done" },
  disputed: { label: "Disputed", tone: "bad" },
  refunded: { label: "Refunded", tone: "neutral" },
  waived: { label: "Waived", tone: "neutral" },
}

const CHANGE: Record<PaymentStatus, string> = {
  refunded: "Refund (the passenger got the money back)",
  waived: "Waive (the passenger doesn't pay)",
  disputed: "Mark as disputed",
  collected: "Paid another way",
  due: "Due",
}

const KIND = { ride: "Quick ride", parcel: "Parcel", shared: "Shared ride" } as const

function ChangeForm({ p }: { p: MobilityPayment }) {
  if (p.next.length === 0) return null
  return (
    <details className="rounded-lg border border-line bg-canvas p-3 text-sm">
      <summary className="cursor-pointer font-medium">Record a change</summary>
      <ActionForm action={setPaymentStatus} className="mt-3">
        <input type="hidden" name="paymentId" value={p.id} />
        <Select name="status" defaultValue={p.next[0]} aria-label="What to record">
          {p.next.map((s) => (
            <option key={s} value={s}>
              {CHANGE[s]}
            </option>
          ))}
        </Select>
        <Input name="note" required minLength={3} maxLength={500} placeholder="Reason (the passenger sees it for refunds and waivers)" aria-label="Reason" />
        <p className="text-xs text-muted">
          A refund here only records it: pay the passenger back by UPI or cash first. Refunds and waivers can&apos;t be undone.
        </p>
        <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
      </ActionForm>
    </details>
  )
}

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ s?: string; q?: string; before?: string }> }) {
  const sp = await searchParams
  const tab = TABS.find((t) => t.id === sp.s)?.id ?? "all"
  const q = (sp.q ?? "").trim().slice(0, 80)
  const query = new URLSearchParams()
  if (tab !== "all") query.set("status", tab)
  if (q) query.set("q", q)
  if (sp.before && /^\d+$/.test(sp.before)) query.set("before", sp.before)
  const res = await portal<{ payments: MobilityPayment[]; nextBefore: number | null }>(`/mobility/payments?${query}`)
  const pill = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm", active ? "border-primary bg-primary text-white" : "border-line bg-white hover:bg-canvas")
  const link = (s: string, extra: Record<string, string> = {}) => {
    const u = new URLSearchParams({ ...(s !== "all" ? { s } : {}), ...(q ? { q } : {}), ...extra })
    return `/payments${u.size ? `?${u}` : ""}`
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Payments"
        description="Fares for quick rides, parcels and shared rides. Pilots mark them paid; record refunds, waivers and disputes here."
      />
      <nav className="flex flex-wrap gap-2" aria-label="Status">
        {TABS.map((t) => (
          <Link key={t.id} href={link(t.id)} className={pill(tab === t.id)} aria-current={tab === t.id ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      <form className="flex flex-wrap items-end gap-2" action="/payments">
        {tab !== "all" ? <input type="hidden" name="s" value={tab} /> : null}
        <Input name="q" defaultValue={q} placeholder="Receipt (BP-000042), name or mobile" className="w-72" aria-label="Search" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {!res.ok ? <Notice tone="error">{res.error}</Notice> : null}
      {res.ok && res.data.payments.length === 0 ? <Empty>No payments match.</Empty> : null}
      {res.ok && res.data.payments.length > 0 ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {res.data.payments.map((p) => (
              <li key={p.id} className="grid gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {inr(p.amountPaise / 100)} <span className="text-sm font-normal text-muted">· {p.method === "upi_qr" ? "UPI" : "Cash"} · {KIND[p.kind]}</span>
                    </p>
                    <p className="truncate text-sm text-muted">
                      {p.receiptNo} · {[p.from, p.to].filter(Boolean).join(" → ") || "—"}
                    </p>
                    <p className="text-sm text-muted">
                      Passenger {p.payer.name}
                      {p.payer.mobile ? ` (${p.payer.mobile})` : ""} · Pilot {p.pilot.name}
                      {p.pilot.mobile ? ` (${p.pilot.mobile})` : ""}
                    </p>
                    <p className="text-xs text-muted">
                      Created {dateTime(p.createdAt)}
                      {p.collectedAt ? ` · paid ${dateTime(p.collectedAt)}` : ""} · ByPass commission {inr(p.commissionPaise / 100)}
                    </p>
                    {p.note ? <p className="mt-1 text-sm">Note: {p.note}</p> : null}
                  </div>
                  <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                </div>
                <ChangeForm p={p} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {res.ok && res.data.nextBefore ? (
        <Link href={link(tab, { before: String(res.data.nextBefore) })} className="text-sm font-medium text-primary">
          Older payments →
        </Link>
      ) : null}
    </div>
  )
}
