import type { Metadata } from "next"
import Link from "next/link"

import { TripsTable } from "@/components/trips-table"
import { Button, ButtonLink, Card, Field, Input, Notice, PageHeader, Select } from "@/components/ui"
import { cn } from "@/lib/cn"
import { addDays, statusLabel, TRIP_STATUSES, todayInIndia } from "@/lib/format"
import { portal, type PlatformOrg, type PlatformTrip } from "@/lib/portal"

export const metadata: Metadata = { title: "All trips" }

const isDate = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v)

export default async function TripsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; org?: string; status?: string }>
}) {
  const sp = await searchParams
  const today = todayInIndia()
  const from = isDate(sp.from) ? sp.from : today
  const to = isDate(sp.to) && sp.to >= from ? sp.to : from
  const org = Number(sp.org) || 0
  const status = TRIP_STATUSES.includes(sp.status as never) ? (sp.status as string) : ""

  const query = new URLSearchParams({ from, to, limit: "500" })
  if (org) query.set("orgId", String(org))
  if (status) query.set("status", status)
  const [trips, orgs] = await Promise.all([
    portal<{ items: PlatformTrip[]; total: number }>(`/trips?${query}`),
    portal<{ items: PlatformOrg[] }>("/orgs"),
  ])

  const quick = [
    { label: "Today", from: today, to: today },
    { label: "Tomorrow", from: addDays(today, 1), to: addDays(today, 1) },
    { label: "Next 7 days", from: today, to: addDays(today, 6) },
    { label: "Last 7 days", from: addDays(today, -6), to: today },
  ]
  const keep = (p: Record<string, string>) => {
    const q = new URLSearchParams(p)
    if (org) q.set("org", String(org))
    if (status) q.set("status", status)
    return `/trips?${q}`
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="All trips"
        description="Trips in every organisation, by appointment date (India time)."
        actions={<ButtonLink href={org ? `/trips/new?org=${org}` : "/trips/new"}>Book a trip</ButtonLink>}
      />
      <Card className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          {quick.map((q) => {
            const active = q.from === from && q.to === to
            return (
              <Link
                key={q.label}
                href={keep({ from: q.from, to: q.to })}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm",
                  active ? "border-primary bg-primary text-white" : "border-line hover:bg-canvas"
                )}
              >
                {q.label}
              </Link>
            )
          })}
        </div>
        <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5" action="/trips">
          <Field label="From"><Input type="date" name="from" defaultValue={from} /></Field>
          <Field label="To"><Input type="date" name="to" defaultValue={to} /></Field>
          <Field label="Organisation">
            <Select name="org" defaultValue={org ? String(org) : ""}>
              <option value="">All organisations</option>
              {(orgs.ok ? orgs.data.items : []).map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select name="status" defaultValue={status}>
              <option value="">Any status</option>
              {TRIP_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </Select>
          </Field>
          <Button type="submit" variant="outline">Apply</Button>
        </form>
      </Card>
      <Card>
        {trips.ok ? (
          <>
            <p className="mb-3 text-sm text-muted">
              {trips.data.total} trip{trips.data.total === 1 ? "" : "s"}
              {trips.data.total > trips.data.items.length ? ` (showing the first ${trips.data.items.length})` : ""}
            </p>
            <TripsTable trips={trips.data.items} empty="No trips match these filters." />
          </>
        ) : (
          <Notice tone="error">{trips.error}</Notice>
        )}
      </Card>
    </div>
  )
}
