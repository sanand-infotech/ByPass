import type { NextRequest } from "next/server"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { authenticatePassenger } from "@/lib/passenger/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The passenger's in-app inbox, newest first. Rows are saved by the trips_notifications edge function whenever a
 * push is sent, so a missed push (or a phone with no push token) is still readable here.
 * Query: unread=1 for unread only, limit (max 100, default 30), offset.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const sp = req.nextUrl.searchParams
  const unreadOnly = ["1", "true"].includes(sp.get("unread") ?? "")
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit")) || 30))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)

  let query = ctx.supabase
    .from("notifications")
    .select("id, created_at, trip_id, title, message, read_at", { count: "exact" })
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1)
  if (unreadOnly) query = query.is("read_at", null)

  const [{ data, count, error }, { count: unread, error: unreadErr }] = await Promise.all([
    query,
    ctx.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", ctx.userId)
      .is("read_at", null),
  ])
  if (error || unreadErr) {
    const failure = error ?? unreadErr
    if (isMissingTableError(failure)) {
      return apiError("Notification inbox is not enabled yet.", 501, "inbox_not_enabled")
    }
    return apiError(failure?.message ?? "Could not load notifications.", 500)
  }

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
