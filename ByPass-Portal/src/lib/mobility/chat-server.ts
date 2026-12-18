import { apiError, apiOk } from "@/lib/api/response"
import { type MobilityCtx, mobilityDbError } from "@/lib/mobility/server"

type Row = Record<string, unknown>

export type ChatMessage = {
  id: number
  mine: boolean
  senderName: string
  kind: string
  body: string | null
  lat: number | null
  lng: number | null
  createdAt: string
}

export type Chat = {
  threadId: number
  /** No new messages after this (24 hours after the trip ends). */
  closedAt: string | null
  open: boolean
  participants: { name: string; role: string; me: boolean }[]
  messages: ChatMessage[]
}

async function threadId(ctx: MobilityCtx, kind: string, refId: number): Promise<{ id: number; closedAt: string | null } | null> {
  // RLS: only participants see the thread.
  const { data, error } = await ctx.db.from("chat_threads").select("id, closed_at").eq("kind", kind).eq("ref_id", refId).maybeSingle()
  if (error) throw error
  return data ? { id: data.id as number, closedAt: (data.closed_at as string | null) ?? null } : null
}

/** The thread of a trip or shared ride, with messages after `after`. Null when the caller isn't in it. */
export async function loadChat(ctx: MobilityCtx, kind: string, refId: number, after: number): Promise<Chat | null> {
  const t = await threadId(ctx, kind, refId)
  if (!t) return null
  const [people, messages] = await Promise.all([
    ctx.db.from("chat_participants").select("account_id, role, display_name").eq("thread_id", t.id),
    ctx.db
      .from("trip_messages")
      .select("id, sender_id, kind, body, created_at")
      .eq("thread_id", t.id)
      .gt("id", after)
      .order("id", { ascending: true })
      .limit(200),
  ])
  if (people.error) throw people.error
  if (messages.error) throw messages.error
  const names = new Map(((people.data ?? []) as Row[]).map((p) => [p.account_id as string, String(p.display_name ?? "").trim().split(/\s+/)[0] || "ByPass"]))
  const rows = (messages.data ?? []) as Row[]
  const locations = rows.some((m) => m.kind === "location")
    ? await ctx.db.from("trip_message_points").select("id, lat, lng").in("id", rows.filter((m) => m.kind === "location").map((m) => m.id as number))
    : { data: [] as Row[], error: null }
  if (locations.error) throw locations.error
  const points = new Map(((locations.data ?? []) as Row[]).map((p) => [p.id as number, p]))
  if (rows.length) await ctx.db.rpc("mark_read", { p_thread_id: t.id })
  return {
    threadId: t.id,
    closedAt: t.closedAt,
    open: !t.closedAt || new Date(t.closedAt).getTime() > Date.now(),
    participants: ((people.data ?? []) as Row[]).map((p) => ({
      name: names.get(p.account_id as string) ?? "ByPass",
      role: p.role as string,
      me: p.account_id === ctx.authUserId,
    })),
    messages: rows.map((m) => ({
      id: m.id as number,
      mine: m.sender_id === ctx.authUserId,
      senderName: names.get(m.sender_id as string) ?? "ByPass",
      kind: m.kind as string,
      body: (m.body as string | null) ?? null,
      lat: (points.get(m.id as number)?.lat as number | undefined) ?? null,
      lng: (points.get(m.id as number)?.lng as number | undefined) ?? null,
      createdAt: m.created_at as string,
    })),
  }
}

export async function sendChat(
  ctx: MobilityCtx,
  kind: string,
  refId: number,
  m: { kind: "text" | "quick_reply" | "location"; body?: string; lat?: number; lng?: number },
): Promise<Response> {
  const t = await threadId(ctx, kind, refId)
  if (!t) return apiError("The chat opens once the trip is booked.", 404, "not_found")
  const { data, error } = await ctx.db.rpc("send_message", {
    p_thread_id: t.id,
    p_kind: m.kind,
    p_body: m.kind === "location" ? null : (m.body ?? null),
    p_lat: m.kind === "location" ? (m.lat ?? null) : null,
    p_lng: m.kind === "location" ? (m.lng ?? null) : null,
    p_voice_path: null,
    p_voice_seconds: null,
  })
  if (error) {
    if (error.message === "chat_closed") return apiError("This chat has closed.", 409, "chat_closed")
    return mobilityDbError(error)
  }
  const chat = await loadChat(ctx, kind, refId, Number(data) - 1)
  const sent = chat?.messages.find((x) => x.id === Number(data))
  return apiOk({ message: sent ?? null }, 201)
}
