import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { logPlatformAction, type Actor, type MutationResult } from "@/lib/platform/org-admin"
import type { Database } from "@/lib/supabase/database.types"

/**
 * Support tickets for the ByPass root console, from every organisation:
 * - "driver": a driver's ticket to their organisation's office (support_tickets). The console
 *   answers as the office, exactly as the portal's Support tickets page does.
 * - "org": an organisation's staff asking the ByPass team (platform_tickets).
 */

type Admin = SupabaseClient<Database>

export type TicketKind = "driver" | "org"
export type TicketStatus = "open" | "answered" | "replied" | "closed"

export type TicketSummary = {
  kind: TicketKind
  id: number
  orgId: number
  orgName: string
  subject: string
  category: string
  status: TicketStatus
  from: string | null
  createdAt: string
  lastMessageAt: string
}

export type TicketMessage = {
  id: number
  /** driver / office (driver tickets), org / platform (organisation tickets). */
  author: "driver" | "office" | "org" | "platform"
  authorName: string | null
  body: string
  createdAt: string
}

export type TicketDetail = TicketSummary & {
  description: string | null
  tripNumber: string | null
  closedAt: string | null
  resolutionNote: string | null
  messages: TicketMessage[]
}

export function parseTicketKind(raw: string | null | undefined): TicketKind | null {
  return raw === "driver" || raw === "org" ? raw : null
}

const STATUSES: TicketStatus[] = ["open", "answered", "replied", "closed"]

export type TicketFilters = { kind?: TicketKind; status?: TicketStatus | "waiting"; orgId?: number }

export function parseTicketFilters(sp: URLSearchParams): TicketFilters {
  const status = sp.get("status")
  return {
    kind: parseTicketKind(sp.get("kind")) ?? undefined,
    status: status === "waiting" ? "waiting" : STATUSES.includes(status as TicketStatus) ? (status as TicketStatus) : undefined,
    orgId: Number(sp.get("orgId")) || undefined,
  }
}

/** "waiting" = the ticket's last word is the customer's (open or replied). */
function statusesFor(filter: TicketFilters["status"]): TicketStatus[] | null {
  if (!filter) return null
  return filter === "waiting" ? ["open", "replied"] : [filter]
}

async function orgNames(admin: Admin, ids: number[]) {
  const unique = [...new Set(ids)]
  const { data } = unique.length ? await admin.from("org").select("id, org_name").in("id", unique) : { data: [] }
  return new Map((data ?? []).map((o) => [o.id, o.org_name ?? `Organisation #${o.id}`]))
}

async function driverNames(admin: Admin, driverIds: number[]) {
  const unique = [...new Set(driverIds)]
  if (!unique.length) return new Map<number, string | null>()
  const { data: drivers } = await admin.from("drivers").select("id, uuid").in("id", unique)
  const uuids = (drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u)
  const { data: users } = uuids.length ? await admin.from("users").select("uuid, name").in("uuid", uuids) : { data: [] }
  const nameBy = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  return new Map((drivers ?? []).map((d) => [d.id, (d.uuid && nameBy.get(d.uuid)) || null]))
}

export async function listTickets(admin: Admin, f: TicketFilters): Promise<TicketSummary[]> {
  const statuses = statusesFor(f.status)
  const out: TicketSummary[] = []

  if (f.kind !== "org") {
    let q = admin
      .from("support_tickets")
      .select("id, org_id, driver_id, category, subject, status, created_at, last_message_at")
      .order("last_message_at", { ascending: false })
      .limit(300)
    if (statuses) q = q.in("status", statuses)
    if (f.orgId) q = q.eq("org_id", f.orgId)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const rows = data ?? []
    const [orgs, drivers] = await Promise.all([orgNames(admin, rows.map((r) => r.org_id)), driverNames(admin, rows.map((r) => r.driver_id))])
    for (const r of rows) {
      out.push({
        kind: "driver",
        id: r.id,
        orgId: r.org_id,
        orgName: orgs.get(r.org_id) ?? `Organisation #${r.org_id}`,
        subject: r.subject,
        category: r.category,
        status: r.status as TicketStatus,
        from: drivers.get(r.driver_id) ?? null,
        createdAt: r.created_at,
        lastMessageAt: r.last_message_at,
      })
    }
  }

  if (f.kind !== "driver") {
    let q = admin
      .from("platform_tickets")
      .select("id, org_id, category, subject, status, created_at, last_message_at, created_by_name, created_by_email")
      .order("last_message_at", { ascending: false })
      .limit(300)
    if (statuses) q = q.in("status", statuses)
    if (f.orgId) q = q.eq("org_id", f.orgId)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const rows = data ?? []
    const orgs = await orgNames(admin, rows.map((r) => r.org_id))
    for (const r of rows) {
      out.push({
        kind: "org",
        id: r.id,
        orgId: r.org_id,
        orgName: orgs.get(r.org_id) ?? `Organisation #${r.org_id}`,
        subject: r.subject,
        category: r.category,
        status: r.status,
        from: r.created_by_name || r.created_by_email,
        createdAt: r.created_at,
        lastMessageAt: r.last_message_at,
      })
    }
  }

  return out.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
}

export async function getTicket(admin: Admin, kind: TicketKind, id: number): Promise<TicketDetail | null> {
  if (kind === "driver") {
    const { data: t, error } = await admin
      .from("support_tickets")
      .select("id, org_id, driver_id, category, subject, description, status, created_at, last_message_at, closed_at, resolution_note, trip_id")
      .eq("id", id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!t) return null
    const [orgs, drivers, { data: messages }, trip] = await Promise.all([
      orgNames(admin, [t.org_id]),
      driverNames(admin, [t.driver_id]),
      admin.from("support_ticket_messages").select("id, author, body, created_at").eq("ticket_id", id).order("created_at"),
      t.trip_id ? admin.from("trips").select("trip_number").eq("id", t.trip_id).maybeSingle() : Promise.resolve({ data: null }),
    ])
    const driver = drivers.get(t.driver_id) ?? null
    return {
      kind,
      id: t.id,
      orgId: t.org_id,
      orgName: orgs.get(t.org_id) ?? `Organisation #${t.org_id}`,
      subject: t.subject,
      category: t.category,
      status: t.status as TicketStatus,
      from: driver,
      createdAt: t.created_at,
      lastMessageAt: t.last_message_at,
      description: t.description,
      tripNumber: (trip.data as { trip_number: string | null } | null)?.trip_number ?? null,
      closedAt: t.closed_at,
      resolutionNote: t.resolution_note,
      messages: (messages ?? []).map((m) => ({
        id: m.id,
        author: m.author === "driver" ? "driver" : "office",
        authorName: m.author === "driver" ? driver : "Office",
        body: m.body,
        createdAt: m.created_at,
      })),
    }
  }

  const { data: t, error } = await admin.from("platform_tickets").select("*").eq("id", id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!t) return null
  const [orgs, { data: messages }] = await Promise.all([
    orgNames(admin, [t.org_id]),
    admin.from("platform_ticket_messages").select("id, author, author_name, body, created_at").eq("ticket_id", id).order("created_at"),
  ])
  return {
    kind,
    id: t.id,
    orgId: t.org_id,
    orgName: orgs.get(t.org_id) ?? `Organisation #${t.org_id}`,
    subject: t.subject,
    category: t.category,
    status: t.status,
    from: t.created_by_name || t.created_by_email,
    createdAt: t.created_at,
    lastMessageAt: t.last_message_at,
    description: null,
    tripNumber: null,
    closedAt: t.closed_at,
    resolutionNote: null,
    messages: (messages ?? []).map((m) => ({
      id: m.id,
      author: m.author,
      authorName: m.author_name,
      body: m.body,
      createdAt: m.created_at,
    })),
  }
}

export const replySchema = z.object({
  body: z.string().trim().min(1, "Write a reply first.").max(2000, "Replies are limited to 2000 characters."),
})

export async function replyToTicket(
  admin: Admin,
  kind: TicketKind,
  id: number,
  input: unknown,
  actor: Actor
): Promise<MutationResult<TicketDetail>> {
  const parsed = replySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reply." }
  const ticket = await getTicket(admin, kind, id)
  if (!ticket) return { ok: false, error: "Ticket not found.", status: 404 }
  if (ticket.status === "closed") return { ok: false, error: "This ticket is closed. Reopen it to reply.", status: 409 }

  // Triggers on both message tables mark the ticket answered and bump last_message_at.
  const { error } =
    kind === "driver"
      ? await admin
          .from("support_ticket_messages")
          .insert({ ticket_id: id, author: "office", author_uuid: actor.authUserId, body: parsed.data.body } as never)
      : await admin.from("platform_ticket_messages").insert({
          ticket_id: id,
          author: "platform",
          author_uuid: actor.authUserId,
          author_name: "ByPass support",
          body: parsed.data.body,
        } as never)
  if (error) return { ok: false, error: error.message }
  await logPlatformAction(admin, actor, ticket.orgId, "ticket.replied", { kind, id })
  const updated = await getTicket(admin, kind, id)
  return updated ? { ok: true, data: updated } : { ok: false, error: "Ticket not found.", status: 404 }
}

export const ticketStatusSchema = z.object({
  action: z.enum(["close", "reopen"]),
  note: z.string().trim().max(500).optional(),
})

export async function changeTicketStatus(
  admin: Admin,
  kind: TicketKind,
  id: number,
  input: unknown,
  actor: Actor
): Promise<MutationResult<TicketDetail>> {
  const parsed = ticketStatusSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Unknown action." }
  const ticket = await getTicket(admin, kind, id)
  if (!ticket) return { ok: false, error: "Ticket not found.", status: 404 }
  const closing = parsed.data.action === "close"
  if (closing === (ticket.status === "closed")) {
    return { ok: false, error: closing ? "This ticket is already closed." : "This ticket is already open.", status: 409 }
  }

  const now = new Date().toISOString()
  const patch: Record<string, unknown> = closing
    ? { status: "closed", closed_at: now, closed_by: kind === "driver" ? "office" : "platform" }
    : { status: "open", closed_at: null, closed_by: null }
  if (kind === "driver") patch.resolution_note = closing ? parsed.data.note || null : null
  else patch.updated_at = now

  const table = kind === "driver" ? "support_tickets" : "platform_tickets"
  const { error } = await admin.from(table).update(patch as never).eq("id", id)
  if (error) return { ok: false, error: error.message }
  await logPlatformAction(admin, actor, ticket.orgId, `ticket.${parsed.data.action}`, { kind, id })
  const updated = await getTicket(admin, kind, id)
  return updated ? { ok: true, data: updated } : { ok: false, error: "Ticket not found.", status: 404 }
}
