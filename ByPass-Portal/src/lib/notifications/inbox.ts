import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiDbError, apiError, apiOk } from "@/lib/api/response"
import { markNotificationsReadSchema } from "@/lib/passenger/rules"
import type { Database } from "@/lib/supabase/database.types"

// The in-app inbox (public.notifications). A row is saved for every push, so a missed push or a phone without a
// push token can still be read. RLS limits every user to their own rows; the queries also filter by user id.

type Db = SupabaseClient<Database>

const notEnabled = () => apiError("Notification inbox is not enabled yet.", 501, "inbox_not_enabled")

/** GET handler body. Query: unread=1 for unread only, limit (max 100, default 30), offset. */
export async function listInbox(supabase: Db, userId: number, sp: URLSearchParams): Promise<Response> {
  const unreadOnly = ["1", "true"].includes(sp.get("unread") ?? "")
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit")) || 30))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)

  let query = supabase
    .from("notifications")
    .select("id, created_at, trip_id, title, message, read_at", { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1)
  if (unreadOnly) query = query.is("read_at", null)

  const [{ data, count, error }, { count: unread, error: unreadErr }] = await Promise.all([
    query,
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null),
  ])
  const failure = error ?? unreadErr
  if (failure) return isMissingTableError(failure) ? notEnabled() : apiDbError(failure, 500)

  return apiOk({
    items: (data ?? []).map((n) => ({
      id: n.id,
      createdAt: n.created_at,
      tripId: n.trip_id,
      title: n.title,
      message: n.message,
      read: n.read_at !== null,
      readAt: n.read_at,
    })),
    unreadCount: unread ?? 0,
    limit,
    offset,
    total: count ?? (data?.length ?? 0),
  })
}

/** POST handler body: `{ ids: [1, 2] }` or `{ all: true }`. Only the caller's own unread rows change. */
export async function markInboxRead(supabase: Db, userId: number, req: Request): Promise<Response> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = markNotificationsReadSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  let update = supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() } as never)
    .eq("user_id", userId)
    .is("read_at", null)
  if (parsed.data.ids) update = update.in("id", parsed.data.ids)

  const { data, error } = await update.select("id")
  if (error) return isMissingTableError(error) ? notEnabled() : apiDbError(error, 400)
  return apiOk({ updated: data?.length ?? 0 })
}
