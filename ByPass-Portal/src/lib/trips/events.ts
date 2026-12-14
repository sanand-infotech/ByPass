import type { SupabaseClient } from "@supabase/supabase-js"

import { isMissingTableError } from "@/lib/api/db-errors"
import type { FieldChange } from "@/lib/dispatch/rules"
import type { Database, TripEventAction } from "@/lib/supabase/database.types"

type Client = SupabaseClient<Database>

export type TripEventInput = {
  orgId: number
  tripId: number
  action: TripEventAction
  userId?: number | null
  actorName?: string | null
  source?: "portal" | "api" | "import" | "platform"
  changes?: FieldChange[]
  note?: string | null
}

/**
 * Adds a line to a trip's change history. Call it after the change was saved.
 * Best-effort: the change already happened, so a failure is logged, not
 * thrown, and a database without trip_events (migration not applied yet) is
 * skipped silently. An "updated" event with nothing changed is not written.
 */
export async function recordTripEvent(supabase: Client, e: TripEventInput): Promise<void> {
  if (e.action === "updated" && (!e.changes || e.changes.length === 0)) return
  const { error } = await supabase.from("trip_events").insert({
    org_id: e.orgId,
    trip_id: e.tripId,
    action: e.action,
    actor_user_id: e.userId ?? null,
    actor_name: e.actorName ?? null,
    source: e.source ?? "portal",
    changes: (e.changes ?? []) as never,
    note: e.note ?? null,
  })
  // 42501: RLS refused it, e.g. a driver who just released the trip is no longer on it.
  if (error && !isMissingTableError(error) && error.code !== "42501") console.error("trip_events insert failed", error.message)
}

/** Same, for several trips at once (bulk import). */
export async function recordTripEvents(supabase: Client, events: TripEventInput[]): Promise<void> {
  if (events.length === 0) return
  const { error } = await supabase.from("trip_events").insert(
    events.map((e) => ({
      org_id: e.orgId,
      trip_id: e.tripId,
      action: e.action,
      actor_user_id: e.userId ?? null,
      actor_name: e.actorName ?? null,
      source: e.source ?? "portal",
      changes: (e.changes ?? []) as never,
      note: e.note ?? null,
    }))
  )
  if (error && !isMissingTableError(error)) console.error("trip_events insert failed", error.message)
}
