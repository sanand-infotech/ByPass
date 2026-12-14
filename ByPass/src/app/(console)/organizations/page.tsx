import type { Metadata } from "next"
import Link from "next/link"

import { Badge, ButtonLink, Card, Empty, Notice, PageHeader } from "@/components/ui"
import { serviceModelLabel } from "@/lib/format"
import { portal, type PlatformOrg } from "@/lib/portal"

export const metadata: Metadata = { title: "Organisations" }

export default async function OrganizationsPage() {
  const res = await portal<{ items: PlatformOrg[] }>("/orgs")
  return (
    <div className="grid gap-6">
      <PageHeader
        title="Organisations"
        description="Client organisations on ByPass. Each has an owner who signs in to the ByPass portal."
        actions={<ButtonLink href="/organizations/new">New organisation</ButtonLink>}
      />
      {!res.ok ? <Notice tone="error">{res.error}</Notice> : null}
      {res.ok && res.data.items.length === 0 ? <Empty>No organisations yet. Create the first one.</Empty> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {(res.ok ? res.data.items : []).map((o) => (
          <Card key={o.id} className="grid gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold">{o.name}</h2>
                <p className="text-sm text-muted">{[o.city, o.timeZone].filter(Boolean).join(" · ") || "No city set"}</p>
              </div>
              <Badge tone={o.serviceModel === "managed" ? "amber" : "neutral"}>{serviceModelLabel(o.serviceModel)}</Badge>
            </div>
            <p className="text-sm">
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
            <div className="flex gap-3 text-sm">
              <Link className="text-primary hover:underline" href={`/trips?org=${o.id}`}>Trips</Link>
              <Link className="text-primary hover:underline" href={`/trips/new?org=${o.id}`}>Book a trip</Link>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
