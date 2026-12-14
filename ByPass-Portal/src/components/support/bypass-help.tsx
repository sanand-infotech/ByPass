"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { closePlatformTicket, createPlatformTicket, replyPlatformTicket, type PlatformTicketResult } from "@/lib/actions/platform-tickets"
import type { PlatformTicketMessagesRow } from "@/lib/supabase/database.types"
import type { OrgPlatformTicket } from "@/lib/data/platform-tickets"
import { orgTicketStatus, PLATFORM_CATEGORY_LABEL } from "@/lib/support/platform-format"

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" })

function useAction() {
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (fn: () => Promise<PlatformTicketResult>, onOk: (id: number) => void) => {
    setError(null)
    start(async () => {
      try {
        const res = await fn()
        if (res.ok) onOk(res.id)
        else setError(res.error)
      } catch {
        setError("Something went wrong. Please try again.")
      }
    })
  }
  return { error, pending, run }
}

export function NewPlatformTicketForm() {
  const router = useRouter()
  const { error, pending, run } = useAction()
  const [subject, setSubject] = useState("")
  const [category, setCategory] = useState("technical")
  const [body, setBody] = useState("")

  return (
    <form
      className="bg-card flex flex-col gap-3 rounded-2xl border p-4"
      onSubmit={(e) => {
        e.preventDefault()
        run(
          () => createPlatformTicket({ subject, category, body }),
          (id) => router.push(`/bypass-help?ticket=${id}`)
        )
      }}
    >
      <div>
        <p className="text-lg font-semibold">Ask the ByPass team</p>
        <p className="text-muted-foreground text-sm">For billing, logins, problems with the portal or apps, or ideas. We reply here.</p>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Topic
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="border-input bg-background h-9 rounded-md border px-3 text-sm"
          disabled={pending}
        >
          {Object.entries(PLATFORM_CATEGORY_LABEL).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Subject
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} required disabled={pending} />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Message
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={4000}
          rows={6}
          required
          disabled={pending}
          placeholder="What happened, and where? Add trip numbers or names if they help."
        />
      </label>
      {error ? <p className="text-destructive text-sm">{error}</p> : null}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send to ByPass"}
        </Button>
      </div>
    </form>
  )
}

export function PlatformTicketThread({
  ticket,
  messages,
}: {
  ticket: OrgPlatformTicket
  messages: Pick<PlatformTicketMessagesRow, "id" | "author" | "author_name" | "body" | "created_at">[]
}) {
  const router = useRouter()
  const { error, pending, run } = useAction()
  const [body, setBody] = useState("")
  const status = orgTicketStatus(ticket.status)
  const closed = ticket.status === "closed"

  return (
    <div className="bg-card flex flex-col gap-4 rounded-2xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">
            #{ticket.id} · {PLATFORM_CATEGORY_LABEL[ticket.category] ?? ticket.category}
          </p>
          <p className="text-lg font-semibold break-words">{ticket.subject}</p>
          <p className="text-muted-foreground text-xs">
            {ticket.created_by_name ?? "Your team"} · raised {when(ticket.created_at)}
          </p>
        </div>
        <Badge variant={status.waitingOnYou ? "default" : "outline"}>{status.label}</Badge>
      </div>

      <div className="flex flex-col gap-3" aria-live="polite">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[85%] rounded-lg p-3 text-sm break-words whitespace-pre-wrap ${
              m.author === "platform" ? "bg-primary text-primary-foreground self-start" : "bg-muted self-end"
            }`}
          >
            <p className="mb-1 text-[11px] opacity-70">
              {m.author === "platform" ? "ByPass support" : (m.author_name ?? "Your team")} · {when(m.created_at)}
            </p>
            {m.body}
          </div>
        ))}
      </div>

      {closed ? (
        <p className="text-muted-foreground text-sm">
          Closed {ticket.closed_at ? when(ticket.closed_at) : ""}
          {ticket.closed_by === "platform" ? " by ByPass" : ticket.closed_by === "org" ? " by your team" : ""}.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={4000}
            placeholder="Write a reply…"
            aria-label="Reply"
            disabled={pending}
          />
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => run(() => closePlatformTicket({ ticketId: ticket.id }), () => router.refresh())}
            >
              Close ticket
            </Button>
            <Button
              disabled={pending || !body.trim()}
              onClick={() =>
                run(
                  () => replyPlatformTicket({ ticketId: ticket.id, body }),
                  () => {
                    setBody("")
                    router.refresh()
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
