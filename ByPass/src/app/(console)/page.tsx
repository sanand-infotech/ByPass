import type { Metadata } from "next"
import Link from "next/link"

import { TripsTable } from "@/components/trips-table"
import { Badge, ButtonLink, Card, Empty, Notice, PageHeader, Stat } from "@/components/ui"
import { serviceModelLabel, todayInIndia } from "@/lib/format"
import { portal, type PlatformOrg, type PlatformTrip } from "@/lib/portal"

export const metadata: Metadata = { title: "Overview" }

export default async function OverviewPage() {
  const today = todayInIndia()
  const [orgs, trips] = await Promise.all([
    portal<{ items: PlatformOrg[] }>("/orgs"),
    portal<{ items: PlatformTrip[]; total: number }>(`/trips?from=${today}&to=${today}&limit=20`),
  ])
  const list = orgs.ok ? orgs.data.items : []
  const sum = (k: keyof PlatformOrg["counts"]) => list.reduce((a, o) => a + o.counts[k], 0)

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Overview"
        description="Every ByPass organisation and today's trips, in India time."
        actions={
          <>
            <ButtonLink href="/organizations/new" variant="outline">New organisation</ButtonLink>
            <ButtonLink href="/trips/new">Book a trip</ButtonLink>
          </>
        }
      />
      {!orgs.ok ? <Notice tone="error">{orgs.error}</Notice> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Organisations" value={list.length} hint={`${list.filter((o) => o.serviceModel === "managed").length} managed by Sanand`} />
        <Stat label="Trips today" value={sum("tripsToday")} />
        <Stat label="Upcoming trips" value={sum("tripsUpcoming")} hint="After today, not cancelled" />
        <Stat label="Drivers" value={sum("drivers")} hint={`${sum("passengers")} passengers`} />
      </div>

      <Card>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">Today&apos;s trips</h2>
          <Link href="/trips" className="text-sm text-primary hover:underline">All trips</Link>
        </div>
        {trips.ok ? (
          <TripsTable trips={trips.data.items} empty="No trips today in any organisation." />
        ) : (
          <Notice tone="error">{trips.error}</Notice>
        )}
      </Card>

      <Card>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">Organisations</h2>
          <Link href="/organizations" className="text-sm text-primary hover:underline">Manage</Link>
        </div>
        {list.length === 0 ? (
          <Empty>No organisations yet.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {list.slice(0, 8).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="font-medium">{o.name}</span>
                <span className="flex items-center gap-2 text-sm text-muted">
                  <Badge tone={o.serviceModel === "managed" ? "amber" : "neutral"}>{serviceModelLabel(o.serviceModel)}</Badge>
                  {o.counts.tripsToday} today
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
