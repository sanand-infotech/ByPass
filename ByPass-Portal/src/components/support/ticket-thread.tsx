"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { closeTicket, replyToTicket } from "@/lib/actions/support"
import type { TicketItem } from "@/lib/data/support"
import type { SupportTicketMessagesRow } from "@/lib/supabase/database.types"
import { CATEGORY_LABEL, officeStatus, ticketDetailRows } from "@/lib/support/format"

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "2-digit", hour: "numeric", minute: "2-digit" })

export function TicketThread({
  ticket,
  messages,
  canReply = true,
  canOpen = { drivers: false, passengers: false, trips: false },
}: {
  ticket: TicketItem
  messages: SupportTicketMessagesRow[]
  /** False for team members with View only access to support tickets. */
  canReply?: boolean
  /** Which profiles the viewer may open; names link only to those. */
  canOpen?: { drivers: boolean; passengers: boolean; trips: boolean }
}) {
  const [body, setBody] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const closed = ticket.status === "closed"
  const status = officeStatus(ticket.status)
  const rows = ticketDetailRows(ticket.details, ticket.trip_id, ticket.tripLabel, {
    trips: canOpen.trips,
    passengers: canOpen.passengers,
    passengerId: ticket.passenger_id,
  })
  const driverName = canOpen.drivers ? (
    <Link
      href={`/drivers/${ticket.driver_id}`}
      className="text-primary font-medium underline-offset-4 hover:underline"
      title="Open the driver's profile"
    >
      {ticket.driverName}
    </Link>
  ) : (
    ticket.driverName
  )

  function run(fn: () => ReturnType<typeof replyToTicket>, onOk: () => void) {
    setError(null)
    start(async () => {
      try {
        const res = await fn()
        if (res.ok) onOk()
        else setError(res.error)
      } catch {
        setError("Something went wrong. Please try again.")
      }
    })
  }

  return (
    <div className="bg-card flex flex-col gap-4 rounded-2xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-muted-foreground text-xs">
            #{ticket.id} · {CATEGORY_LABEL[ticket.category] ?? ticket.category}
          </p>
          <p className="text-lg font-semibold">{ticket.subject}</p>
          <p className="text-muted-foreground text-xs">
            {driverName} · raised {when(ticket.created_at)}
          </p>
        </div>
        <Badge variant={status.needsOffice ? "default" : "outline"}>{status.label}</Badge>
      </div>

      {rows.length > 0 ? (
        <dl className="bg-muted/40 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg border p-3 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-muted-foreground">{r.label}</dt>
              <dd className="text-right font-medium">
                {r.href ? (
                  <Link href={r.href} className="text-primary underline-offset-4 hover:underline">
                    {r.value}
                  </Link>
                ) : (
                  r.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="flex flex-col gap-3" aria-live="polite">
        <div className="bg-muted/50 rounded-lg p-3 text-sm whitespace-pre-wrap">{ticket.description}</div>
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[85%] rounded-lg p-3 text-sm whitespace-pre-wrap ${
              m.author === "office" ? "bg-primary text-primary-foreground self-end" : "bg-muted self-start"
            }`}
          >
            <p className="mb-1 text-[11px] opacity-70">
              {m.author === "office" ? "Office" : ticket.driverName} · {when(m.created_at)}
            </p>
            {m.body}
          </div>
        ))}
      </div>

      {closed ? (
        <p className="text-muted-foreground text-sm">
          Closed {ticket.closed_at ? when(ticket.closed_at) : ""}
          {ticket.closed_by ? ` by ${ticket.closed_by}` : ""}
          {ticket.resolution_note ? ` — ${ticket.resolution_note}` : ""}
        </p>
      ) : !canReply ? (
        <p className="text-muted-foreground text-sm">You can read this ticket. Replying needs Full access to Support tickets.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={2000}
            placeholder="Reply to the driver…"
            aria-label="Reply"
            disabled={pending}
          />
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                run(
                  () => closeTicket({ ticketId: ticket.id }),
                  () => toast.success("Ticket closed")
                )
              }
            >
              Close ticket
            </Button>
            <Button
              disabled={pending || !body.trim()}
              onClick={() =>
                run(
                  () => replyToTicket({ ticketId: ticket.id, body }),
                  () => {
                    setBody("")
                    toast.success("Reply sent")
                  }
                )
              }
            >
              {pending ? "Sending…" : "Send reply"}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
