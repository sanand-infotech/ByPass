"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import { describeDbError } from "@/lib/api/db-errors"

export type SupportActionResult = { ok: true } | { ok: false; error: string }

const replySchema = z.object({
  ticketId: z.number().int().positive(),
  body: z.string().trim().min(1, "Write a reply first.").max(2000, "Replies are limited to 2000 characters."),
})

async function requireStaff() {
  const user = await requireCurrentUser()
  // Answering and closing tickets needs Full access to Support tickets.
  return user.orgId && canEdit(user, "support") ? (user as typeof user & { orgId: number }) : null
}

export async function replyToTicket(input: { ticketId: number; body: string }): Promise<SupportActionResult> {
  const user = await requireStaff()
  if (!user) return { ok: false, error: "Your account isn't linked to an organization." }
  const parsed = replySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reply." }

  const supabase = await createClient()
  const { data: ticket } = await supabase
    .from("support_tickets")
    .select("id, status")
    .eq("id", parsed.data.ticketId)
    .eq("org_id", user.orgId)
    .maybeSingle()
  if (!ticket) return { ok: false, error: "Ticket not found." }
  if (ticket.status === "closed") return { ok: false, error: "This ticket is closed." }

  // A database trigger marks the ticket "answered" and bumps last_message_at.
  const { error } = await supabase
    .from("support_ticket_messages")
    .insert({ ticket_id: ticket.id, author: "office", body: parsed.data.body })
  if (error) return { ok: false, error: describeDbError(error).message }

  revalidatePath("/support-tickets")
  return { ok: true }
}

export async function closeTicket(input: { ticketId: number; note?: string }): Promise<SupportActionResult> {
  const user = await requireStaff()
  if (!user) return { ok: false, error: "Your account isn't linked to an organization." }
  const parsed = z
    .object({ ticketId: z.number().int().positive(), note: z.string().trim().max(500).optional() })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid request." }

  const supabase = await createClient()
  const { data: updated, error } = await supabase
    .from("support_tickets")
    .update({ status: "closed", resolution_note: parsed.data.note || null })
    .eq("id", parsed.data.ticketId)
    .eq("org_id", user.orgId)
    .neq("status", "closed")
    .select("id")
  if (error) return { ok: false, error: describeDbError(error).message }
  if (!updated?.length) return { ok: false, error: "This ticket is already closed." }

  revalidatePath("/support-tickets")
  return { ok: true }
}
