import type { Metadata } from "next"
import Link from "next/link"

import { Badge, Card, Empty, Notice, PageHeader } from "@/components/ui"
import { cn } from "@/lib/cn"
import { dateTime, ticketNeedsUs, ticketStatusLabel } from "@/lib/format"
import { portal, type PlatformOrgListItem, type TicketSummary } from "@/lib/portal"

export const metadata: Metadata = { title: "Tickets" }

const KINDS = [
  { id: "", label: "All" },
  { id: "org", label: "From organisations" },
  { id: "driver", label: "From drivers" },
] as const

const STATUSES = [
  { id: "waiting", label: "Needs a reply" },
  { id: "answered", label: "Answered" },
  { id: "closed", label: "Closed" },
  { id: "", label: "All" },
] as const

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string; org?: string }> }) {
  const sp = await searchParams
  const kind = KINDS.find((k) => k.id === sp.kind)?.id ?? ""
  const status = sp.status === undefined ? "waiting" : (STATUSES.find((s) => s.id === sp.status)?.id ?? "")
  const org = Number(sp.org) || 0

  const q = new URLSearchParams()
  if (kind) q.set("kind", kind)
  if (status) q.set("status", status)
  if (org) q.set("orgId", String(org))
  const [res, orgs] = await Promise.all([
    portal<{ items: TicketSummary[] }>(`/tickets?${q}`),
    org ? portal<{ items: PlatformOrgListItem[] }>("/orgs?status=all") : Promise.resolve(null),
  ])
  const orgName = org && orgs?.ok ? orgs.data.items.find((o) => o.id === org)?.name : null

  const href = (next: { kind?: string; status?: string }) => {
    const p = new URLSearchParams()
    const k = next.kind ?? kind
    const s = next.status ?? status
    if (k) p.set("kind", k)
    p.set("status", s)
    if (org) p.set("org", String(org))
    return `/tickets?${p}`
  }
  const pill = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm", active ? "border-primary bg-primary text-white" : "border-line bg-white hover:bg-canvas")

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Tickets"
        description={
          orgName
            ? `Tickets of ${orgName}.`
            : "Questions organisations send to ByPass, and drivers' tickets to their office, from every organisation."
        }
      />
      <div className="grid gap-2">
        <nav className="flex flex-wrap gap-2" aria-label="Who sent it">
          {KINDS.map((k) => (
            <Link key={k.id || "all"} href={href({ kind: k.id })} className={pill(kind === k.id)} aria-current={kind === k.id ? "page" : undefined}>
              {k.label}
            </Link>
          ))}
        </nav>
        <nav className="flex flex-wrap gap-2" aria-label="Status">
          {STATUSES.map((s) => (
            <Link key={s.id || "all"} href={href({ status: s.id })} className={pill(status === s.id)} aria-current={status === s.id ? "page" : undefined}>
              {s.label}
            </Link>
          ))}
          {org ? (
            <Link href={`/tickets?status=${status}${kind ? `&kind=${kind}` : ""}`} className="px-2 py-1 text-sm text-primary hover:underline">
              Show all organisations
            </Link>
          ) : null}
        </nav>
      </div>
      {!res.ok ? <Notice tone="error">{res.error}</Notice> : null}
      {res.ok && res.data.items.length === 0 ? <Empty>No tickets here.</Empty> : null}
      {res.ok && res.data.items.length > 0 ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {res.data.items.map((t) => (
              <li key={`${t.kind}-${t.id}`}>
                <Link href={`/tickets/${t.kind}/${t.id}`} className="flex items-start justify-between gap-3 p-4 hover:bg-canvas">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{t.subject}</p>
                    <p className="truncate text-sm text-muted">
                      {t.kind === "org" ? "Organisation" : "Driver"} #{t.id} · {t.orgName}
                      {t.from ? ` · ${t.from}` : ""} · {dateTime(t.lastMessageAt)}
                    </p>
                  </div>
                  <Badge tone={ticketNeedsUs(t.status) ? "amber" : t.status === "closed" ? "neutral" : "done"}>{ticketStatusLabel(t.status)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}
