import type { Metadata } from "next"

import { Card, Notice, PageHeader } from "@/components/ui"
import { todayInIndia } from "@/lib/format"
import { portal, type PlatformOrg, type PlatformPerson } from "@/lib/portal"
import { BookTripForm } from "./book-trip-form"

export const metadata: Metadata = { title: "Book a trip" }

export default async function BookTripPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  // Only active organisations take new bookings.
  const orgs = await portal<{ items: PlatformOrg[] }>("/orgs?status=active")
  const list = orgs.ok ? orgs.data.items : []
  const requested = Number((await searchParams).org) || 0
  const orgId = list.some((o) => o.id === requested) ? requested : (list[0]?.id ?? 0)

  const [passengers, drivers] = orgId
    ? await Promise.all([
        portal<{ items: PlatformPerson[] }>(`/orgs/${orgId}/passengers`),
        portal<{ items: PlatformPerson[] }>(`/orgs/${orgId}/drivers`),
      ])
    : [null, null]

  return (
    <div className="grid max-w-3xl gap-6">
      <PageHeader title="Book a trip" description="Book for any organisation. The trip appears in that organisation's ByPass portal straight away." />
      {!orgs.ok ? <Notice tone="error">{orgs.error}</Notice> : null}
      {orgs.ok && list.length === 0 ? <Notice tone="info">Create an organisation first.</Notice> : null}
      {orgId ? (
        <Card>
          <BookTripForm
            key={orgId}
            orgs={list.map((o) => ({ id: o.id, name: o.name }))}
            orgId={orgId}
            passengers={passengers?.ok ? passengers.data.items.filter((p) => p.isActive) : []}
            drivers={drivers?.ok ? drivers.data.items.filter((d) => d.isActive) : []}
            today={todayInIndia()}
          />
        </Card>
      ) : null}
    </div>
  )
}
