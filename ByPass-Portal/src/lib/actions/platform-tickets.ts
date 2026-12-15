"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/** An organisation's questions to the ByPass team. Writes go through RLS as the signed-in user. */

export type PlatformTicketResult = { ok: true; id: number } | { ok: false; error: string }

const body = z.string().trim().min(1, "Write your message first.").max(4000, "Messages are limited to 4000 characters.")

const createSchema = z.object({
  subject: z.string().trim().min(3, "Add a short subject.").max(120, "Keep the subject under 120 characters."),
  category: z.enum(["billing", "account", "technical", "feature", "other"]),
  body,
})

async function staff() {
  const user = await requireCurrentUser()
  return user.orgId ? (user as typeof user & { orgId: number }) : null
}

export async function createPlatformTicket(input: { subject: string; category: string; body: string }): Promise<PlatformTicketResult> {
  const user = await staff()
  if (!user) return { ok: false, error: "Your account isn't linked to an organization." }
  const parsed = createSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." }

  const supabase = await createClient()
  const { data: ticket, error } = await supabase
    .from("platform_tickets")
    .insert({
      org_id: user.orgId,
      created_by: user.uuid,
      created_by_name: user.name,
      created_by_email: user.email,
      category: parsed.data.category,
      subject: parsed.data.subject,
      status: "open",
    } as never)
    .select("id")
    .single()
  if (error || !ticket) return { ok: false, error: error?.message ?? "Could not send your question." }

  const { error: messageError } = await supabase.from("platform_ticket_messages").insert({
    ticket_id: ticket.id,
    author: "org",
    author_uuid: user.uuid,
    author_name: user.name,
    body: parsed.data.body,
  } as never)
  if (messageError) {
    // Don't leave an empty ticket behind. Staff can't delete tickets, so the server cleans up.
    await createAdminClient()?.from("platform_tickets").delete().eq("id", ticket.id)
    return { ok: false, error: messageError.message }
  }

  revalidatePath("/bypass-help")
  return { ok: true, id: ticket.id }
}

export async function replyPlatformTicket(input: { ticketId: number; body: string }): Promise<PlatformTicketResult> {
  const user = await staff()
  if (!user) return { ok: false, error: "Your account isn't linked to an organization." }
  const parsed = z.object({ ticketId: z.number().int().positive(), body }).safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reply." }

  const supabase = await createClient()
  const { data: ticket } = await supabase
    .from("platform_tickets")
    .select("id, status")
    .eq("id", parsed.data.ticketId)
    .eq("org_id", user.orgId)
    .maybeSingle()
  if (!ticket) return { ok: false, error: "Ticket not found." }
  if (ticket.status === "closed") return { ok: false, error: "This ticket is closed. Open a new one if you still need help." }

  const { error } = await supabase.from("platform_ticket_messages").insert({
    ticket_id: ticket.id,
    author: "org",
    author_uuid: user.uuid,
    author_name: user.name,
    body: parsed.data.body,
  } as never)
  if (error) return { ok: false, error: error.message }
  revalidatePath("/bypass-help")
  return { ok: true, id: ticket.id }
}

export async function closePlatformTicket(input: { ticketId: number }): Promise<PlatformTicketResult> {
  const user = await staff()
  if (!user) return { ok: false, error: "Your account isn't linked to an organization." }
  const parsed = z.object({ ticketId: z.number().int().positive() }).safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid request." }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("platform_tickets")
    .update({ status: "closed", closed_by: "org", closed_at: new Date().toISOString(), updated_at: new Date().toISOString() } as never)
    .eq("id", parsed.data.ticketId)
    .eq("org_id", user.orgId)
    .neq("status", "closed")
    .select("id")
  if (error) return { ok: false, error: error.message }
  if (!data?.length) return { ok: false, error: "This ticket is already closed." }
  revalidatePath("/bypass-help")
  return { ok: true, id: parsed.data.ticketId }
}
