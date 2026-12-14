import type { NextRequest } from "next/server"
import { isMissingTableError } from "@/lib/api/db-errors"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { markNotificationsReadSchema } from "@/lib/passenger/rules"
import { authenticatePassenger } from "@/lib/passenger/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Mark notifications read: `{ ids: [1, 2] }` or `{ all: true }`. Only the passenger's own rows can change. */
export async function POST(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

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

  let update = ctx.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() } as never)
    .eq("user_id", ctx.userId)
    .is("read_at", null)
  if (parsed.data.ids) update = update.in("id", parsed.data.ids)

  const { data, error } = await update.select("id")
  if (error) {
    if (isMissingTableError(error)) {
      return apiError("Notification inbox is not enabled yet.", 501, "inbox_not_enabled")
    }
    return apiError(error.message, 400)
  }
  return apiOk({ updated: data?.length ?? 0 })
}
