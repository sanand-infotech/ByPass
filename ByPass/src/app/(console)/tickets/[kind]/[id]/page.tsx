import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, Card, Field, Input, Notice, PageHeader } from "@/components/ui"
import { cn } from "@/lib/cn"
import { dateTime, ticketNeedsUs, ticketStatusLabel } from "@/lib/format"
import { portal, type TicketDetail } from "@/lib/portal"
import { changeTicketStatus, replyToTicket } from "../../../ticket-actions"

export const metadata: Metadata = { title: "Ticket" }

export default async function TicketPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const p = await params
  const kind = p.kind === "org" || p.kind === "driver" ? p.kind : null
  const id = Number(p.id)
  if (!kind || !Number.isInteger(id) || id <= 0) notFound()
  const res = await portal<TicketDetail>(`/tickets/${kind}/${id}`)
  if (!res.ok && res.status === 404) notFound()
  if (!res.ok) return <Notice tone="error">{res.error}</Notice>
  const t = res.data
  const closed = t.status === "closed"
  // Our side of the conversation: the office for driver tickets, ByPass support for organisation tickets.
  const ours = (author: string) => author === "office" || author === "platform"

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.subject}
        description={`${kind === "org" ? "Organisation ticket" : "Driver ticket"} #${t.id} · ${t.category} · raised ${dateTime(t.createdAt)}`}
        actions={<Badge tone={ticketNeedsUs(t.status) ? "amber" : closed ? "neutral" : "done"}>{ticketStatusLabel(t.status)}</Badge>}
      />
      <Card className="grid gap-1 text-sm">
        <p>
          <span className="text-muted">Organisation: </span>
          <Link className="text-primary hover:underline" href={`/organizations/${t.orgId}`}>{t.orgName}</Link>
        </p>
        <p>
          <span className="text-muted">{kind === "org" ? "From: " : "Driver: "}</span>
          {t.from ?? "Unknown"}
        </p>
        {t.tripNumber ? (
          <p>
            <span className="text-muted">Trip: </span>
            {t.tripNumber}
          </p>
        ) : null}
        {kind === "driver" ? (
          <p className="text-xs text-muted">You reply as the organisation&apos;s office; the driver sees it in the app like any office reply.</p>
        ) : null}
      </Card>

      <section className="grid gap-3" aria-label="Conversation">
        {t.description ? <div className="rounded-xl bg-white p-4 text-sm whitespace-pre-wrap shadow-sm">{t.description}</div> : null}
        {t.messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "max-w-[85%] rounded-xl p-4 text-sm break-words whitespace-pre-wrap",
              ours(m.author) ? "justify-self-end bg-primary text-white" : "justify-self-start bg-white shadow-sm"
            )}
          >
            <p className="mb-1 text-[11px] opacity-75">
              {m.author === "platform" ? "ByPass support" : m.author === "office" ? "Office" : (m.authorName ?? t.from ?? "Customer")} ·{" "}
              {dateTime(m.createdAt)}
            </p>
            {m.body}
          </div>
        ))}
      </section>

      {closed ? (
        <Card className="grid gap-3">
          <p className="text-sm text-muted">
            Closed {t.closedAt ? dateTime(t.closedAt) : ""}
            {t.resolutionNote ? ` — ${t.resolutionNote}` : ""}.
          </p>
          <ActionForm action={changeTicketStatus}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="action" value="reopen" />
            <div>
              <SubmitButton variant="outline" pendingLabel="Reopening…">Reopen ticket</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <ActionForm action={replyToTicket} resetOnDone>
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="id" value={t.id} />
              <Field label="Reply">
                <textarea
                  name="body"
                  required
                  maxLength={2000}
                  rows={5}
                  className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder={kind === "org" ? "Answer as ByPass support…" : "Answer the driver as the office…"}
                />
              </Field>
              <div>
                <SubmitButton pendingLabel="Sending…">Send reply</SubmitButton>
              </div>
            </ActionForm>
          </Card>
          <Card>
            <ActionForm action={changeTicketStatus}>
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="id" value={t.id} />
              <input type="hidden" name="action" value="close" />
              {kind === "driver" ? (
                <Field label="Resolution note (optional)">
                  <Input name="note" maxLength={500} />
                </Field>
              ) : null}
              <div>
                <SubmitButton variant="outline" pendingLabel="Closing…">Close ticket</SubmitButton>
              </div>
            </ActionForm>
          </Card>
        </div>
      )}
    </div>
  )
}
