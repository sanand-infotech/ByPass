import "server-only"

import { isMissingTableError } from "@/lib/api/db-errors"
import { getDriverNames } from "@/lib/data/driver-names"
import { TRIP_FIELD_LABEL, type FieldChange } from "@/lib/dispatch/rules"
import { createClient } from "@/lib/supabase/server"
import type { TripEventAction } from "@/lib/supabase/database.types"

export type TripHistoryEntry = {
  key: string
  at: string
  /** Recorded portal / API changes, or progress the driver app wrote on the trip itself. */
  kind: TripEventAction | "progress"
  title: string
  by: string | null
  source: "portal" | "api" | "import" | "platform" | "driver app" | null
  changes: { label: string; from: string; to: string }[]
  note: string | null
}

export type TripHistory = { entries: TripHistoryEntry[]; enabled: boolean }

const ACTION_TITLE: Record<TripEventAction, string> = {
  created: "Trip booked",
  updated: "Trip edited",
  assigned: "Driver assigned",
  unassigned: "Driver removed",
  status: "Status changed",
  cancelled: "Trip cancelled",
  uncancelled: "Trip brought back",
  no_show: "Passenger no-show",
  will_call_activated: "Will call activated",
  billed: "Marked as billed",
  unbilled: "Billing undone",
}

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  started: "Started",
  pickedUp: "Picked up",
  dropping: "Dropping off",
  droppedOff: "Dropped off",
  completed: "Completed",
  cancelled: "Cancelled",
}

function addressText(v: unknown): string {
  if (!v || typeof v !== "object") return "—"
  const a = v as Record<string, unknown>
  return [a.street, a.city, a.state, a.zipcode].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ") || "—"
}

function progressEntries(actual: unknown): TripHistoryEntry[] {
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return []
  const out: TripHistoryEntry[] = []
  for (const [leg, legLabel] of [
    ["pickup", ""],
    ["return", "Return: "],
  ] as const) {
    const l = (actual as Record<string, unknown>)[leg]
    if (!l || typeof l !== "object") continue
    for (const [k, label] of [
      ["pickup", "Passenger picked up"],
      ["drop", "Passenger dropped off"],
    ] as const) {
      const v = (l as Record<string, unknown>)[k]
      if (typeof v === "string" && !Number.isNaN(Date.parse(v))) {
        out.push({ key: `p-${leg}-${k}`, at: v, kind: "progress", title: `${legLabel}${label}`, by: null, source: "driver app", changes: [], note: null })
      }
    }
  }
  return out
}

/**
 * A trip's history, newest first: booking, every portal / API change with who
 * made it, and the pickup / drop-off times the driver app recorded.
 */
export async function getTripHistory(orgId: number, tripId: number): Promise<TripHistory> {
  const supabase = await createClient()
  const [{ data: trip }, events] = await Promise.all([
    supabase.from("trips").select("id, created_at, actual_time").eq("org_id", orgId).eq("id", tripId).maybeSingle(),
    supabase.from("trip_events").select("*").eq("org_id", orgId).eq("trip_id", tripId).order("at", { ascending: false }).limit(200),
  ])
  if (!trip) return { entries: [], enabled: true }
  const enabled = !(events.error && isMissingTableError(events.error))
  const rows = events.data ?? []

  // Names for ids that appear in the changes.
  const ids = (field: string) =>
    [
      ...new Set(
        rows.flatMap((r) =>
          ((r.changes as FieldChange[] | null) ?? []).filter((c) => c.field === field).flatMap((c) => [c.from, c.to]).filter((v): v is number => typeof v === "number")
        )
      ),
    ]
  const driverIds = ids("driver_id")
  const passengerIds = ids("passenger_id")
  const sourceIds = ids("funding_source")
  const actorIds = [...new Set(rows.map((r) => r.actor_user_id).filter((v): v is number => v != null))]
  const [driverNames, { data: pax }, { data: sources }, { data: actors }] = await Promise.all([
    driverIds.length ? getDriverNames(orgId, driverIds) : Promise.resolve(new Map<number, string>()),
    passengerIds.length ? supabase.from("passengers").select("id, uuid").in("id", passengerIds) : Promise.resolve({ data: [] as { id: number; uuid: string | null }[] }),
    sourceIds.length ? supabase.from("funding_sources").select("id, name").in("id", sourceIds) : Promise.resolve({ data: [] as { id: number; name: string | null }[] }),
    actorIds.length ? supabase.from("users").select("id, name").in("id", actorIds) : Promise.resolve({ data: [] as { id: number; name: string | null }[] }),
  ])
  const paxUuids = (pax ?? []).map((p) => p.uuid).filter((u): u is string => !!u)
  const { data: paxUsers } = paxUuids.length ? await supabase.from("users").select("uuid, name").in("uuid", paxUuids) : { data: [] }
  const paxName = new Map((pax ?? []).map((p) => [p.id, (paxUsers ?? []).find((u) => u.uuid === p.uuid)?.name ?? `Passenger #${p.id}`]))
  const sourceName = new Map((sources ?? []).map((s) => [s.id, s.name ?? `Funding source #${s.id}`]))
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.name]))

  const show = (field: string, v: unknown): string => {
    if (v == null || v === "") return "—"
    if (field === "driver_id") return driverNames.get(Number(v)) ?? `Driver #${v}`
    if (field === "passenger_id") return paxName.get(Number(v)) ?? `Passenger #${v}`
    if (field === "funding_source") return sourceName.get(Number(v)) ?? `#${v}`
    if (field === "trip_status") return STATUS_LABEL[String(v)] ?? String(v)
    if (field.endsWith("_address")) return addressText(v)
    if (typeof v === "boolean") return v ? "Yes" : "No"
    if (typeof v === "string" && /^\d{2}:\d{2}(:\d{2})?$/.test(v)) return v.slice(0, 5)
    return String(v)
  }

  const recorded: TripHistoryEntry[] = rows.map((r) => ({
    key: `e-${r.id}`,
    at: r.at,
    kind: r.action,
    title: ACTION_TITLE[r.action] ?? r.action,
    by: (r.actor_user_id != null ? actorName.get(r.actor_user_id) : null) ?? r.actor_name,
    source: r.source,
    changes: ((r.changes as FieldChange[] | null) ?? []).map((c) => ({
      label: TRIP_FIELD_LABEL[c.field] ?? c.field,
      from: show(c.field, c.from),
      to: show(c.field, c.to),
    })),
    note: r.note,
  }))

  const entries = [...recorded, ...progressEntries(trip.actual_time)]
  // Trips booked before history was recorded still show when they were booked.
  if (!recorded.some((e) => e.kind === "created")) {
    entries.push({ key: "created", at: trip.created_at, kind: "created", title: "Trip booked", by: null, source: null, changes: [], note: null })
  }
  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return { entries, enabled }
}
