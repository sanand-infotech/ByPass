import "server-only"

import { createClient } from "@/lib/supabase/server"
import type { PlatformTicketMessagesRow, PlatformTicketsRow } from "@/lib/supabase/database.types"

/** The organisation's own tickets to the ByPass team. RLS limits these reads to the user's organisation. */

export type OrgPlatformTicket = Pick<
  PlatformTicketsRow,
  "id" | "subject" | "category" | "status" | "created_at" | "last_message_at" | "created_by_name" | "closed_at" | "closed_by"
>

export async function getOrgPlatformTickets(orgId: number): Promise<{ items: OrgPlatformTicket[]; error: string | null }> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("platform_tickets")
    .select("id, subject, category, status, created_at, last_message_at, created_by_name, closed_at, closed_by")
    .eq("org_id", orgId)
    .order("last_message_at", { ascending: false })
    .limit(200)
  // Before migration 20261220000100 the table doesn't exist: no tickets yet.
  if (error && (error.code === "42P01" || error.code === "PGRST205")) return { items: [], error: null }
  return { items: (data ?? []) as OrgPlatformTicket[], error: error?.message ?? null }
}

export async function getOrgPlatformTicket(
  orgId: number,
  id: number
): Promise<{ ticket: OrgPlatformTicket; messages: Pick<PlatformTicketMessagesRow, "id" | "author" | "author_name" | "body" | "created_at">[] } | null> {
  const supabase = await createClient()
  const [{ data: ticket }, { data: messages }] = await Promise.all([
    supabase
      .from("platform_tickets")
      .select("id, subject, category, status, created_at, last_message_at, created_by_name, closed_at, closed_by")
      .eq("org_id", orgId)
      .eq("id", id)
      .maybeSingle(),
    supabase.from("platform_ticket_messages").select("id, author, author_name, body, created_at").eq("ticket_id", id).order("created_at"),
  ])
  if (!ticket) return null
  return { ticket: ticket as OrgPlatformTicket, messages: messages ?? [] }
}
