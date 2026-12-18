import type { Metadata } from "next"
import Link from "next/link"

import { Badge, Card, Empty, Notice, PageHeader } from "@/components/ui"
import { cn } from "@/lib/cn"
import { dateTime, VEHICLE_LABEL, VERIFICATION_LABEL, verificationTone } from "@/lib/format"
import { portal, type PilotListItem } from "@/lib/portal"

export const metadata: Metadata = { title: "Pilot reviews" }

const TABS = [
  { id: "submitted", label: "Waiting for review" },
  { id: "rejected", label: "Sent back" },
  { id: "draft", label: "Filling in" },
  { id: "approved", label: "Approved" },
  { id: "all", label: "All" },
] as const

export default async function PilotsPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const sp = await searchParams
  const tab = TABS.find((t) => t.id === sp.v)?.id ?? "submitted"
  const res = await portal<{ items: PilotListItem[] }>(`/mobility/pilots?verification=${tab}`)
  const pill = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm", active ? "border-primary bg-primary text-white" : "border-line bg-white hover:bg-canvas")

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Pilot reviews"
        description="Pilots who applied to drive with ByPass. Check their licence, vehicle and papers, then approve or send back."
      />
      <nav className="flex flex-wrap gap-2" aria-label="Status">
        {TABS.map((t) => (
          <Link key={t.id} href={`/pilots?v=${t.id}`} className={pill(tab === t.id)} aria-current={tab === t.id ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      {!res.ok ? <Notice tone="error">{res.error}</Notice> : null}
      {res.ok && res.data.items.length === 0 ? (
        <Empty>{tab === "submitted" ? "No applications are waiting. You're up to date." : "Nobody here."}</Empty>
      ) : null}
      {res.ok && res.data.items.length > 0 ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {res.data.items.map((p) => (
              <li key={p.id}>
                <Link href={`/pilots/${p.id}`} className="flex items-start justify-between gap-3 p-4 hover:bg-canvas">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="truncate text-sm text-muted">
                      {p.mobile}
                      {p.city ? ` · ${p.city}` : ""}
                      {p.vehicle ? ` · ${VEHICLE_LABEL[p.vehicle.type] ?? p.vehicle.type} ${p.vehicle.registration}` : " · no vehicle yet"}
                      {` · updated ${dateTime(p.updatedAt)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {p.accountStatus === "suspended" ? <Badge tone="bad">Account suspended</Badge> : null}
                    <Badge tone={verificationTone(p.verification)}>{VERIFICATION_LABEL[p.verification]}</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}
