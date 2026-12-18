import type { Metadata } from "next"
import Link from "next/link"

import { Badge, Button, Card, Empty, Input, Notice, PageHeader, Select } from "@/components/ui"
import { longDate, VERIFICATION_LABEL } from "@/lib/format"
import { portal, type MobilityAccount } from "@/lib/portal"

export const metadata: Metadata = { title: "Pilots and passengers" }

const ROLE_STATUS: Record<string, string> = { pending: "pending", active: "active", suspended: "suspended" }

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ role?: string; status?: string; q?: string }> }) {
  const sp = await searchParams
  const role = sp.role === "pilot" || sp.role === "passenger" ? sp.role : ""
  const status = sp.status === "active" || sp.status === "suspended" ? sp.status : ""
  const q = (sp.q ?? "").slice(0, 60)
  const query = new URLSearchParams()
  if (role) query.set("role", role)
  if (status) query.set("status", status)
  if (q) query.set("q", q)
  const res = await portal<{ items: MobilityAccount[] }>(`/mobility/accounts?${query}`)

  return (
    <div className="grid gap-6">
      <PageHeader title="Pilots and passengers" description="Everyone who signed up in the ByPass app. Organisation drivers and passengers are under Organisations." />
      <form className="flex flex-wrap items-end gap-2" action="/people">
        <Input name="q" defaultValue={q} placeholder="Name, email or mobile" className="w-64" aria-label="Search" />
        <Select name="role" defaultValue={role} className="w-40" aria-label="Role">
          <option value="">Every role</option>
          <option value="pilot">Pilots</option>
          <option value="passenger">Passengers</option>
        </Select>
        <Select name="status" defaultValue={status} className="w-40" aria-label="Account status">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </Select>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {!res.ok ? <Notice tone="error">{res.error}</Notice> : null}
      {res.ok && res.data.items.length === 0 ? <Empty>No one matches.</Empty> : null}
      {res.ok && res.data.items.length > 0 ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {res.data.items.map((a) => (
              <li key={a.id}>
                <Link href={`/people/${a.id}`} className="flex items-start justify-between gap-3 p-4 hover:bg-canvas">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.name}</p>
                    <p className="truncate text-sm text-muted">
                      {a.mobile}
                      {a.email ? ` · ${a.email}` : ""}
                      {a.city ? ` · ${a.city}` : ""} · joined {longDate(a.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    {a.status === "suspended" ? <Badge tone="bad">Suspended</Badge> : null}
                    {a.roles.map((r) => (
                      <Badge key={r.role} tone={r.status === "active" ? "done" : r.status === "suspended" ? "bad" : "amber"}>
                        {r.role === "pilot" ? "Pilot" : "Passenger"}
                        {r.status !== "active" ? ` · ${r.role === "pilot" && r.status === "pending" && a.pilotVerification ? VERIFICATION_LABEL[a.pilotVerification].toLowerCase() : ROLE_STATUS[r.status]}` : ""}
                      </Badge>
                    ))}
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
