"use server"

import { revalidatePath } from "next/cache"

import { portal, type TicketDetail } from "@/lib/portal"
import type { FormState } from "./org-actions"

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim()

function ticketPath(f: FormData) {
  const kind = text(f, "kind") === "org" ? "org" : "driver"
  return `/tickets/${kind}/${Number(text(f, "id"))}`
}

export async function replyToTicket(_prev: FormState, f: FormData): Promise<FormState> {
  const path = ticketPath(f)
  const res = await portal<TicketDetail>(`${path}/messages`, { method: "POST", body: { body: text(f, "body") } })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath(path)
  revalidatePath("/tickets")
  return { status: "done", message: "Reply sent." }
}

export async function changeTicketStatus(_prev: FormState, f: FormData): Promise<FormState> {
  const path = ticketPath(f)
  const action = text(f, "action") === "reopen" ? "reopen" : "close"
  const res = await portal<TicketDetail>(path, { method: "PATCH", body: { action, note: text(f, "note") || undefined } })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath(path)
  revalidatePath("/tickets")
  return { status: "done", message: action === "close" ? "Ticket closed." : "Ticket reopened." }
}
