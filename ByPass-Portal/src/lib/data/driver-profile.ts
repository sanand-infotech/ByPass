import "server-only"

import { getDriverDetail, type DriverDetail } from "@/lib/data/drivers"
import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import {
  averageRating,
  parseFeedback,
  rangeStartDate,
  summarizeEarnings,
  type EarningsRange,
  type EarningsSummary,
  type ParsedFeedback,
} from "@/lib/drivers/profile-format"

/** One failed section must not blank the whole profile: every section carries its own error. */
type Section<T> = { data: T; error?: string }

export type ProfileStatus = {
  isInactive: boolean
  onBreak: boolean
  on: string | null
  run: string | null
  lastEvent: string | null
  nextEvent: string | null
  lastLocation: string | null
  alternatePhone: string | null
  address: string | null
}

export type ProfileVehicle = { id: number; name: string | null; licensePlate: string | null; make: string | null; model: string | null }

export type ProfileEarnings = {
  currency: string
  lifetime: EarningsSummary
  range: EarningsSummary
  recent: {
    id: number
    tripDate: string | null
    tripId: number | null
    profileName: string | null
    net: number
    isPaid: boolean
    reference: string | null
  }[]
  disputes: { total: number; open: number }
  truncated: boolean
}

export type ProfileDocument = { id: number; kind: string; status: string; note: string | null; updatedAt: string }
export type ProfilePaperwork = {
  status: string
  note: string | null
  registration: string | null
  insurer: string | null
  insuranceExpiry: string | null
} | null

export type ProfileTrips = {
  total: number
  completed: number
  cancelled: number
  recent: { id: number; tripNumber: string; date: string | null; status: string | null }[]
}

export type FeedbackEntry = { tripId: number; tripNumber: string; date: string | null } & ParsedFeedback
export type ProfileFeedback = {
  received: FeedbackEntry[]
  given: FeedbackEntry[]
  receivedAverage: number | null
  givenAverage: number | null
}

export type ProfileShift = {
  id: number
  type: string | null
  time: string | null
  odometer: string | null
  vehicle: string | null
  address: string | null
}

/** A vehicle this driver was assigned, and when. */
export type ProfileVehicleAssignment = {
  id: number
  vehicleId: number
  vehicle: string
  assignedAt: string
  unassignedAt: string | null
  source: string
}

export type ProfileTicket = { id: number; subject: string; category: string; status: string; lastMessageAt: string }

export type DriverProfile = {
  detail: DriverDetail
  status: Section<ProfileStatus | null>
  vehicle: Section<ProfileVehicle[]>
  earnings: Section<ProfileEarnings | null>
  documents: Section<{ documents: ProfileDocument[]; paperwork: ProfilePaperwork }>
  trips: Section<ProfileTrips | null>
  feedback: Section<ProfileFeedback | null>
  shifts: Section<ProfileShift[]>
  tickets: Section<ProfileTicket[]>
  vehicleHistory: Section<ProfileVehicleAssignment[]>
}

const EARNINGS_ROW_LIMIT = 10000

export async function getDriverProfile(
  orgId: number,
  driverId: number,
  range: EarningsRange
): Promise<DriverProfile | null> {
  const supabase = await createClient()
  const from = rangeStartDate(range)

  const [detail, status, vehicle, earnings, documents, trips, feedback, shifts, tickets, vehicleHistory] = await Promise.all([
    getDriverDetail(orgId, driverId),
    (async (): Promise<Section<ProfileStatus | null>> => {
      const { data, error } = await supabase
        .from("drivers")
        .select("is_inactive, on_break, on, run, last_event, next_event, last_location, alternate_phone, address")
        .eq("id", driverId)
        .eq("org_id", orgId)
        .maybeSingle()
      if (error) return { data: null, error: error.message }
      if (!data) return { data: null }
      return {
        data: {
          isInactive: !!data.is_inactive,
          onBreak: !!data.on_break,
          on: data.on,
          run: data.run,
          lastEvent: data.last_event,
          nextEvent: data.next_event,
          lastLocation: data.last_location,
          alternatePhone: data.alternate_phone ?? null,
          address: data.address,
        },
      }
    })(),

    (async (): Promise<Section<ProfileVehicle[]>> => {
      const { data, error } = await supabase
        .from("vehicles")
        .select("id, name, license_plate, make, model")
        .eq("org_id", orgId)
        .eq("driver_id", driverId)
      if (error) return { data: [], error: error.message }
      return {
        data: (data ?? []).map((v) => ({
          id: v.id,
          name: v.name,
          licensePlate: v.license_plate,
          make: v.make,
          model: v.model,
        })),
      }
    })(),

    (async (): Promise<Section<ProfileEarnings | null>> => {
      const [items, disputes] = await Promise.all([
        supabase
          .from("payment_run_items")
          .select("id, trip_id, trip_date, profile_name, net_amount, paid_amount, is_paid, payment_reference, currency")
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
          .order("trip_date", { ascending: false })
          .limit(EARNINGS_ROW_LIMIT),
        supabase.from("trip_payout_disputes").select("status").eq("org_id", orgId).eq("driver_id", driverId).limit(500),
      ])
      if (items.error) return { data: null, error: items.error.message }
      const rows = items.data ?? []
      const inRange = rows.filter((r) => !from || (r.trip_date && r.trip_date.slice(0, 10) >= from))
      const dispRows = disputes.data ?? []
      return {
        data: {
          currency: rows[0]?.currency ?? "INR",
          lifetime: summarizeEarnings(rows, null),
          range: summarizeEarnings(rows, from),
          recent: inRange.slice(0, 15).map((r) => ({
            id: r.id,
            tripDate: r.trip_date,
            tripId: r.trip_id,
            profileName: r.profile_name,
            net: Number(r.net_amount ?? 0),
            isPaid: !!r.is_paid,
            reference: r.payment_reference,
          })),
          disputes: {
            total: dispRows.length,
            open: dispRows.filter((d) => d.status === "open" || d.status === "under_review").length,
          },
          truncated: rows.length >= EARNINGS_ROW_LIMIT,
        },
        error: disputes.error?.message,
      }
    })(),

    (async (): Promise<Section<{ documents: ProfileDocument[]; paperwork: ProfilePaperwork }>> => {
      const [docs, vehicle] = await Promise.all([
        supabase
          .from("driver_documents")
          .select("id, kind, review_status, review_note, updated_at")
          .eq("org_id", orgId)
          .eq("driver_id", driverId),
        // A driver can have paperwork for several vehicles: show the newest.
        supabase
          .from("driver_vehicle_details")
          .select("review_status, review_note, registration_number, insurer, insurance_expiry")
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
          .order("updated_at", { ascending: false })
          .limit(1),
      ])
      const error = docs.error?.message ?? vehicle.error?.message
      const paper = vehicle.data?.[0] ?? null
      return {
        data: {
          documents: (docs.data ?? []).map((d) => ({
            id: d.id,
            kind: d.kind,
            status: d.review_status,
            note: d.review_note,
            updatedAt: d.updated_at,
          })),
          paperwork: paper
            ? {
                status: paper.review_status,
                note: paper.review_note,
                registration: paper.registration_number,
                insurer: paper.insurer,
                insuranceExpiry: paper.insurance_expiry,
              }
            : null,
        },
        error,
      }
    })(),

    (async (): Promise<Section<ProfileTrips | null>> => {
      const count = (status?: string) => {
        let q = supabase
          .from("trips")
          .select("id", { count: "exact", head: true })
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
        if (status) q = q.eq("trip_status", status as never)
        return q
      }
      const [total, completed, cancelled, recent] = await Promise.all([
        count(),
        count("completed"),
        count("cancelled"),
        supabase
          .from("trips")
          .select("id, trip_number, appointment_date, trip_status")
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
          .order("appointment_date", { ascending: false })
          .limit(15),
      ])
      const error = total.error?.message ?? recent.error?.message
      if (error) return { data: null, error }
      return {
        data: {
          total: total.count ?? 0,
          completed: completed.count ?? 0,
          cancelled: cancelled.count ?? 0,
          recent: (recent.data ?? []).map((t) => ({
            id: t.id,
            tripNumber: t.trip_number ?? `#${t.id}`,
            date: t.appointment_date,
            status: t.trip_status,
          })),
        },
      }
    })(),

    (async (): Promise<Section<ProfileFeedback | null>> => {
      const [recv, given] = await Promise.all([
        supabase
          .from("trips")
          .select("id, trip_number, appointment_date, passenger_feedback")
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
          .not("passenger_feedback", "is", null)
          .order("appointment_date", { ascending: false })
          .limit(100),
        supabase
          .from("trips")
          .select("id, trip_number, appointment_date, driver_feedback")
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
          .not("driver_feedback", "is", null)
          .order("appointment_date", { ascending: false })
          .limit(100),
      ])
      const error = recv.error?.message ?? given.error?.message
      if (error) return { data: null, error }
      const toEntries = <T extends { id: number; trip_number: string | null; appointment_date: string | null }>(
        rows: T[],
        pick: (r: T) => unknown
      ): FeedbackEntry[] =>
        rows.flatMap((r) => {
          const f = parseFeedback(pick(r))
          return f ? [{ tripId: r.id, tripNumber: r.trip_number ?? `#${r.id}`, date: r.appointment_date, ...f }] : []
        })
      const received = toEntries(recv.data ?? [], (r) => r.passenger_feedback)
      const givenEntries = toEntries(given.data ?? [], (r) => r.driver_feedback)
      return {
        data: {
          received,
          given: givenEntries,
          receivedAverage: averageRating(received),
          givenAverage: averageRating(givenEntries),
        },
      }
    })(),

    (async (): Promise<Section<ProfileShift[]>> => {
      // address / vehicle_id come from later migrations: read them only where they exist.
      const { data, error } = await selectWithOptionalColumns<{
        id: number
        pull_type: string | null
        time: string | null
        odometer_reading: string | null
        address?: string | null
        vehicle_id?: number | null
      }>(
        (columns) =>
          supabase
            .from("pull_in_out_history")
            .select(columns)
            .eq("org_id", orgId)
            .eq("driver_id", driverId)
            .not("time", "is", null)
            .order("time", { ascending: false })
            .limit(20),
        ["id", "pull_type", "time", "odometer_reading"],
        ["address", "vehicle_id"]
      )
      if (error) return { data: [], error: error.message }
      const ids = [...new Set((data ?? []).map((r) => r.vehicle_id).filter((v): v is number => v != null))]
      const names = new Map<number, string>()
      if (ids.length) {
        const { data: vs } = await supabase.from("vehicles").select("id, name, license_plate").eq("org_id", orgId).in("id", ids)
        for (const v of vs ?? []) names.set(v.id, [v.name, v.license_plate].filter(Boolean).join(" · ") || `Vehicle #${v.id}`)
      }
      return {
        data: (data ?? []).map((r) => ({
          id: r.id,
          type: r.pull_type,
          time: r.time,
          odometer: r.odometer_reading,
          vehicle: r.vehicle_id != null ? (names.get(r.vehicle_id) ?? `Vehicle #${r.vehicle_id}`) : null,
          address: r.address ?? null,
        })),
      }
    })(),

    (async (): Promise<Section<ProfileTicket[]>> => {
      const { data, error } = await supabase
        .from("support_tickets")
        .select("id, subject, category, status, last_message_at")
        .eq("org_id", orgId)
        .eq("driver_id", driverId)
        .order("last_message_at", { ascending: false })
        .limit(20)
      if (error) return { data: [], error: error.message }
      return {
        data: (data ?? []).map((t) => ({
          id: t.id,
          subject: t.subject,
          category: t.category,
          status: t.status,
          lastMessageAt: t.last_message_at,
        })),
      }
    })(),

    (async (): Promise<Section<ProfileVehicleAssignment[]>> => {
      const { data, error } = await supabase
        .from("vehicle_driver_assignments")
        .select("id, vehicle_id, assigned_at, unassigned_at, source")
        .eq("org_id", orgId)
        .eq("driver_id", driverId)
        .order("assigned_at", { ascending: false })
        .limit(50)
      if (error) {
        const missing = error.code === "42P01" || error.code === "PGRST205"
        return { data: [], error: missing ? undefined : error.message }
      }
      const ids = [...new Set((data ?? []).map((r) => r.vehicle_id))]
      const names = new Map<number, string>()
      if (ids.length) {
        const { data: vs } = await supabase.from("vehicles").select("id, name, license_plate").eq("org_id", orgId).in("id", ids)
        for (const v of vs ?? []) names.set(v.id, [v.name, v.license_plate].filter(Boolean).join(" · ") || `Vehicle #${v.id}`)
      }
      return {
        data: (data ?? []).map((r) => ({
          id: r.id,
          vehicleId: r.vehicle_id,
          vehicle: names.get(r.vehicle_id) ?? `Vehicle #${r.vehicle_id}`,
          assignedAt: r.assigned_at,
          unassignedAt: r.unassigned_at,
          source: r.source,
        })),
      }
    })(),
  ])

  if (!detail) return null
  return { detail, status, vehicle, earnings, documents, trips, feedback, shifts, tickets, vehicleHistory }
}
