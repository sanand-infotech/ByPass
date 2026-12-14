import "server-only"

import { getDriverNames } from "@/lib/data/driver-names"
import { createClient } from "@/lib/supabase/server"
import type { SupportTicketMessagesRow, SupportTicketsRow } from "@/lib/supabase/database.types"

export type TicketItem = SupportTicketsRow & { driverName: string; tripLabel: string | null }
export type TicketFilter = "active" | "closed" | "all"

export async function getTickets(
  orgId: number,
  filter: TicketFilter,
  /** Tickets with activity (last message) in this inclusive yyyy-mm-dd range. */
  range?: { from: string; to: string }
): Promise<{ items: TicketItem[]; error?: string }> {
  const supabase = await createClient()
  let q = supabase
    .from("support_tickets")
    .select("*")
    .eq("org_id", orgId)
    .order("last_message_at", { ascending: false })
    .limit(200)
  if (filter === "active") q = q.neq("status", "closed")
  if (filter === "closed") q = q.eq("status", "closed")
  if (range) q = q.gte("last_message_at", `${range.from}T00:00:00`).lte("last_message_at", `${range.to}T23:59:59.999`)

  const { data, error } = await q
  if (error) return { items: [], error: error.message }
  const names = await getDriverNames(orgId, (data ?? []).map((t) => t.driver_id))
  return {
    items: (data ?? []).map((t) => ({
      ...t,
      driverName: names.get(t.driver_id) ?? `Driver #${t.driver_id}`,
      tripLabel: null,
    })),
  }
}

export async function getTicketThread(
  orgId: number,
  ticketId: number
): Promise<{ ticket: TicketItem; messages: SupportTicketMessagesRow[] } | null> {
  const supabase = await createClient()
  const { data: ticket } = await supabase
    .from("support_tickets")
    .select("*")
    .eq("id", ticketId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (!ticket) return null
  const [{ data: messages }, names, trip] = await Promise.all([
    supabase
      .from("support_ticket_messages")
      .select("*")
      .eq("ticket_id", ticketId)
      .order("created_at", { ascending: true })
      .limit(500),
    getDriverNames(orgId, [ticket.driver_id]),
    ticket.trip_id
      ? supabase.from("trips").select("trip_number").eq("id", ticket.trip_id).eq("org_id", orgId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  return {
    ticket: {
      ...ticket,
      driverName: names.get(ticket.driver_id) ?? `Driver #${ticket.driver_id}`,
      tripLabel: trip.data?.trip_number ? `Trip ${trip.data.trip_number}` : null,
    },
    messages: messages ?? [],
  }
}
