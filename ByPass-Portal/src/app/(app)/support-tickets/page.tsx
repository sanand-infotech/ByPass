import Link from "next/link"
import { LifeBuoy } from "lucide-react"
import type { Metadata } from "next"

import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { TicketThread } from "@/components/support/ticket-thread"
import { Badge } from "@/components/ui/badge"
import { canEdit, canView } from "@/lib/auth/permissions"
import { requireFeature } from "@/lib/auth/require-feature"
import { CATEGORY_LABEL, isUrgentTicket, officeStatus } from "@/lib/support/format"
import { serverToday } from "@/lib/data/dashboard"
import { getTicketThread, getTickets, type TicketFilter } from "@/lib/data/support"
import { ALL_TIME_FROM, DEFAULT_PRESETS, resolveDateRange } from "@/lib/dates/range"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Support Tickets" }

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

const FILTERS: { id: TicketFilter; label: string }[] = [
  { id: "active", label: "Open" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
]

export default async function SupportTicketsPage({ searchParams }: PageProps<"/support-tickets">) {
  const user = await requireFeature("support")
  const params = await searchParams
  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const raw = one(params.status)
  const filter: TicketFilter = raw === "closed" || raw === "all" ? raw : "active"
  const selectedId = Number(one(params.ticket)) || null
  // All time by default, so an open ticket is never hidden by the date filter.
  const range = resolveDateRange(params, serverToday().dateStr, "all")
  const dated = range.from !== ALL_TIME_FROM

  const [{ items, error }, thread] = await Promise.all([
    getTickets(user.orgId, filter, dated ? range : undefined),
    selectedId ? getTicketThread(user.orgId, selectedId) : Promise.resolve(null),
  ])

  // Status tabs and ticket links keep the chosen date range.
  const href = (status: TicketFilter, ticket?: number) => {
    const qs = new URLSearchParams({ status })
    for (const k of ["range", "from", "to"]) {
      const v = one(params[k])
      if (v) qs.set(k, v)
    }
    if (ticket) qs.set("ticket", String(ticket))
    return `/support-tickets?${qs.toString()}`
  }

  return (
    <PageShell>
      <PageHeader
        icon={LifeBuoy}
        eyebrow="People"
        title="Support Tickets"
        description={<>Questions and issues raised by drivers from the app.</>}
      />

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={href(f.id)}
            className={`rounded-full border px-3 py-1 text-sm ${filter === f.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            {f.label}
          </Link>
        ))}
        <DateRangeFilter
          from={range.from}
          to={range.to}
          preset={range.preset}
          presets={[...DEFAULT_PRESETS, "all"]}
          className="ml-auto"
        />
      </div>

      {error ? <p className="text-destructive text-sm">Could not load tickets: {error}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="bg-card divide-y overflow-hidden rounded-2xl border">
          {items.length === 0 ? (
            <p className="text-muted-foreground p-8 text-center text-sm">{dated ? "No tickets with activity in this period." : "No tickets here."}</p>
          ) : (
            items.map((t) => (
              <Link
                key={t.id}
                href={href(filter, t.id)}
                className={`hover:bg-muted/50 flex items-start justify-between gap-3 p-3 ${t.id === selectedId ? "bg-muted" : ""}`}
              >
                <div className="min-w-0">
                  <p className={`truncate text-sm font-medium ${isUrgentTicket(t.details) ? "text-destructive" : ""}`}>
                    {isUrgentTicket(t.details) ? (
                      <Badge variant="destructive" className="mr-1.5 align-middle">
                        Urgent
                      </Badge>
                    ) : null}
                    {t.subject}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    #{t.id} · {t.driverName} · {CATEGORY_LABEL[t.category] ?? t.category} ·{" "}
                    {new Date(t.last_message_at).toLocaleString("en-US", { month: "short", day: "2-digit", hour: "numeric", minute: "2-digit" })}
                  </p>
                </div>
                <Badge variant={officeStatus(t.status).needsOffice ? "default" : "outline"} className="shrink-0">
                  {officeStatus(t.status).label}
                </Badge>
              </Link>
            ))
          )}
        </div>

        <div>
          {thread ? (
            <TicketThread key={thread.ticket.id + ":" + thread.messages.length} ticket={thread.ticket} messages={thread.messages} canReply={canEdit(user, "support")} canOpen={{ drivers: canView(user, "drivers"), passengers: canView(user, "passengers"), trips: canView(user, "dispatch") }} />
          ) : selectedId ? (
            <p className="text-muted-foreground p-8 text-center text-sm">Ticket not found.</p>
          ) : (
            <p className="text-muted-foreground p-8 text-center text-sm">Select a ticket to read and reply.</p>
          )}
        </div>
      </div>
    </PageShell>
  )
}
