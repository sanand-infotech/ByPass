import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { getDispatchRules } from "@/lib/data/dispatch-settings"
import { noShowPlan } from "@/lib/dispatch/rules"
import { missingColumn } from "@/lib/supabase/optional-columns"
import type { Database } from "@/lib/supabase/database.types"
import { recordTripEvent } from "@/lib/trips/events"

type Client = SupabaseClient<Database>

export type NoShowTrip = {
  id: number
  trip_status: string | null
  trip_type: string | null
  appt_completed: boolean | null
}

export type NoShowResult = { ok: true; returnCancelled: boolean } | { ok: false; error: string; code: "invalid_state" | "update_failed" }

/**
 * Marks the passenger a no-show: the trip is cancelled with `no_show_at` set, and the
 * return leg too when the org's Dispatch rules say so. One place for the portal's
 * "Mark no-show" and the driver app's no-show (POST /api/v1/trips/:id/no-show).
 */
export async function applyNoShow(
  supabase: Client,
  orgId: number,
  trip: NoShowTrip,
  actor: { userId: number | null; actorName?: string | null; source?: "portal" | "api"; note?: string | null }
): Promise<NoShowResult> {
  if (trip.trip_status === "cancelled" || trip.trip_status === "completed") {
    return { ok: false, error: `This trip is already ${trip.trip_status}.`, code: "invalid_state" }
  }
  const rules = await getDispatchRules(supabase, orgId)
  const plan = noShowPlan(trip, rules, new Date().toISOString())
  let { error } = await supabase.from("trips").update(plan.patch as never).eq("org_id", orgId).eq("id", trip.id)
  // A database without the no_show_at migration still records the cancellation and its reason.
  if (error && missingColumn(error) === "no_show_at") {
    const { no_show_at: _dropped, ...rest } = plan.patch
    void _dropped
    ;({ error } = await supabase.from("trips").update(rest as never).eq("org_id", orgId).eq("id", trip.id))
  }
  if (error) return { ok: false, error: error.message, code: "update_failed" }

  const legNote = plan.returnCancelled ? "Return leg cancelled too" : trip.trip_type === "round" ? "Return leg kept" : null
  await recordTripEvent(supabase, {
    orgId,
    tripId: trip.id,
    action: "no_show",
    userId: actor.userId,
    actorName: actor.actorName ?? null,
    source: actor.source ?? "portal",
    changes: [{ field: "trip_status", from: trip.trip_status, to: "cancelled" }],
    note: [actor.note, legNote].filter(Boolean).join(". ") || null,
  })
  return { ok: true, returnCancelled: plan.returnCancelled }
}
