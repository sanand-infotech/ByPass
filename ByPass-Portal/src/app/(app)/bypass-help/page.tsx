import Link from "next/link"
import { Headset } from "lucide-react"
import type { Metadata } from "next"

import { NewPlatformTicketForm, PlatformTicketThread } from "@/components/support/bypass-help"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { getOrgPlatformTicket, getOrgPlatformTickets } from "@/lib/data/platform-tickets"
import { orgTicketStatus, PLATFORM_CATEGORY_LABEL } from "@/lib/support/platform-format"

export const metadata: Metadata = { title: "Ask ByPass" }

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

export default async function ByPassHelpPage({ searchParams }: PageProps<"/bypass-help">) {
  const user = await requireCurrentUser()
  if (!user.orgId) return <NoOrgNotice />
  const params = await searchParams
  const selectedId = Number(one(params.ticket)) || null

  const [{ items, error }, thread] = await Promise.all([
    getOrgPlatformTickets(user.orgId),
    selectedId ? getOrgPlatformTicket(user.orgId, selectedId) : Promise.resolve(null),
  ])
  const showForm = !selectedId && (one(params.new) === "1" || items.length === 0)

  return (
    <PageShell>
      <PageHeader
        icon={Headset}
        eyebrow="Help"
        title="Ask ByPass"
        description="Questions for the ByPass team at Sanand: billing, logins, problems and ideas."
        actions={
          <Button asChild>
            <Link href="/bypass-help?new=1">New question</Link>
          </Button>
        }
      />

      {error ? <p className="text-destructive text-sm">Could not load your tickets: {error}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="bg-card divide-y self-start overflow-hidden rounded-2xl border">
          {items.length === 0 ? (
            <p className="text-muted-foreground p-8 text-center text-sm">No questions yet.</p>
          ) : (
            items.map((t) => {
              const status = orgTicketStatus(t.status)
              return (
                <Link
                  key={t.id}
                  href={`/bypass-help?ticket=${t.id}`}
                  className={`hover:bg-muted/50 flex items-start justify-between gap-3 p-3 ${t.id === selectedId ? "bg-muted" : ""}`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{t.subject}</p>
                    <p className="text-muted-foreground truncate text-xs">
                      #{t.id} · {PLATFORM_CATEGORY_LABEL[t.category] ?? t.category} ·{" "}
                      {new Date(t.last_message_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" })}
                    </p>
                  </div>
                  <Badge variant={status.waitingOnYou ? "default" : "outline"} className="shrink-0">
                    {status.label}
                  </Badge>
                </Link>
              )
            })
          )}
        </div>

        <div>
          {thread ? (
            <PlatformTicketThread key={`${thread.ticket.id}:${thread.messages.length}:${thread.ticket.status}`} ticket={thread.ticket} messages={thread.messages} />
          ) : selectedId ? (
            <p className="text-muted-foreground p-8 text-center text-sm">Ticket not found.</p>
          ) : showForm ? (
            <NewPlatformTicketForm />
          ) : (
            <p className="text-muted-foreground p-8 text-center text-sm">Select a question to read the replies, or ask a new one.</p>
          )}
        </div>
      </div>
    </PageShell>
  )
}
