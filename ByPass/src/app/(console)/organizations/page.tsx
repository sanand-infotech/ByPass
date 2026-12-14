import type { Metadata } from "next"
import Link from "next/link"

import { Badge, ButtonLink, Card, Empty, Notice, PageHeader } from "@/components/ui"
import { cn } from "@/lib/cn"
import { orgStatusLabel, orgStatusTone, serviceModelLabel } from "@/lib/format"
import { portal, type PlatformOrgListItem } from "@/lib/portal"

export const metadata: Metadata = { title: "Organisations" }

const TABS = [
  { id: "current", label: "Current" },
  { id: "active", label: "Active" },
  { id: "disabled", label: "Disabled" },
  { id: "deleted", label: "Deleted" },
  { id: "all", label: "All" },
] as const

export default async function OrganizationsPage({ searchParams }: { searchParams: Promise<{ status?: string; erased?: string }> }) {
  const sp = await searchParams
  const tab = TABS.find((t) => t.id === sp.status)?.id ?? "current"
  const res = await portal<{ items: PlatformOrgListItem[] }>(`/orgs?status=${tab}`)
  const items = res.ok ? res.data.items : []

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Organisations"
        description="Client organisations on ByPass. Open one to rename it, disable or delete it, reset passwords or set its billing."
        actions={<ButtonLink href="/organizations/new">New organisation</ButtonLink>}
      />
      {sp.erased !== undefined ? (
        <Notice tone="success">Organisation erased with all of its data ({Number(sp.erased) || 0} sign-ins removed).</Notice>
      ) : null}
      <nav className="flex flex-wrap gap-2" aria-label="Filter by status">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "current" ? "/organizations" : `/organizations?status=${t.id}`}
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
      {!res.ok ? <Notice tone="error">{res.error}</Notice> : null}
      {res.ok && items.length === 0 ? (
        <Empty>{tab === "current" ? "No organisations yet. Create the first one." : "No organisations here."}</Empty>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        {items.map((o) => (
          <Card key={o.id} className={cn("grid gap-3", o.status !== "active" && "bg-canvas")}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate font-semibold">
                  <Link href={`/organizations/${o.id}`} className="hover:text-primary hover:underline">
                    {o.name}
                  </Link>
                </h2>
                <p className="text-sm text-muted">{[o.city, o.timeZone].filter(Boolean).join(" · ") || "No city set"}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-1">
                {o.status !== "active" ? <Badge tone={orgStatusTone(o.status)}>{orgStatusLabel(o.status)}</Badge> : null}
                <Badge tone={o.serviceModel === "managed" ? "amber" : "neutral"}>{serviceModelLabel(o.serviceModel)}</Badge>
              </div>
            </div>
            {o.status !== "active" && o.statusReason ? <p className="text-sm text-muted">Reason: {o.statusReason}</p> : null}
            <p className="text-sm break-words">
              <span className="text-muted">Owner: </span>
              {o.owner ? `${o.owner.name ?? ""} ${o.owner.email ? `(${o.owner.email})` : ""}`.trim() : <span className="text-bad">none</span>}
            </p>
            <dl className="grid grid-cols-4 gap-2 text-center">
              {[
                ["Today", o.counts.tripsToday],
                ["Upcoming", o.counts.tripsUpcoming],
                ["Drivers", o.counts.drivers],
                ["Passengers", o.counts.passengers],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas py-2">
                  <dt className="text-[11px] text-muted">{k}</dt>
                  <dd className="font-bold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-3 text-sm">
              <Link className="font-semibold text-primary hover:underline" href={`/organizations/${o.id}`}>Manage</Link>
              <Link className="text-primary hover:underline" href={`/trips?org=${o.id}`}>Trips</Link>
              {o.status === "active" ? (
                <Link className="text-primary hover:underline" href={`/trips/new?org=${o.id}`}>Book a trip</Link>
              ) : null}
              <Link className="text-primary hover:underline" href={`/tickets?org=${o.id}`}>Tickets</Link>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
