import "server-only"

import { getDriverNames } from "@/lib/data/driver-names"
import { serverToday } from "@/lib/data/dashboard"
import {
  attentionItems,
  driverRequestFeed,
  driversOnShift,
  expiryCutoff,
  hoursWorked,
  type AttentionItem,
  type DriverRequest,
  type TodayBreakdown,
} from "@/lib/dashboard/summary"
import { dayKpis, type DayKpis, type MetricTrip } from "@/lib/dispatch/metrics"
import { getDispatchRules, getFundingSourceRules, getOrgTimeZone, ratesForSource } from "@/lib/data/dispatch-settings"
import { activeProfiles, getSourceBillingProfiles } from "@/lib/data/source-billing"
import { profileChargeForRow } from "@/lib/billing/source-profile"
import { rangeStartDate, summarizeEarnings, type EarningsSummary } from "@/lib/drivers/profile-format"
import { createClient } from "@/lib/supabase/server"
import { buildShifts } from "@/lib/vehicles/history"

/** Each block can fail on its own without taking the dashboard down. */
export type Block<T> = { data: T; error?: string }

const IN_PROGRESS = ["started", "pickedUp", "dropping"] as const

export async function getTodayBreakdown(orgId: number): Promise<Block<TodayBreakdown>> {
  const supabase = await createClient()
  const { dateStr } = serverToday()
  const count = (status?: string | readonly string[], exclude?: string) => {
    let q = supabase
      .from("trips")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("appointment_date", dateStr)
    if (typeof status === "string") q = q.eq("trip_status", status as never)
    if (Array.isArray(status)) q = q.in("trip_status", [...status] as never)
    if (exclude) q = q.neq("trip_status", exclude as never)
    return q
  }
  const [total, completed, cancelled, inProgress, pending] = await Promise.all([
    count(undefined, "cancelled"),
    count("completed"),
    count("cancelled"),
    count(IN_PROGRESS),
    count("pending"),
  ])
  const error = [total, completed, cancelled, inProgress, pending].find((r) => r.error)?.error?.message
  return {
    data: {
      total: total.count ?? 0,
      completed: completed.count ?? 0,
      cancelled: cancelled.count ?? 0,
      inProgress: inProgress.count ?? 0,
      upcoming: pending.count ?? 0,
    },
    error,
  }
}

export type KpiBlock = { today: DayKpis; yesterday: DayKpis; lateAfterMinutes: number }

const KPI_COLUMNS =
  "appointment_date, funding_source, trip_status, driver_id, trip_type, appt_completed, trip_time_only, return_trip_time_only, return_appointment_date, actual_time, mileage, charges_per_mile, fixed_charges, space_type, wheel_chair, extra_passengers"

/**
 * Today's KPI row with yesterday's figures to compare: late pickups, completion,
 * on-time pickups, miles driven and estimated revenue.
 */
export async function getKpiBlock(orgId: number): Promise<Block<KpiBlock>> {
  const supabase = await createClient()
  const { dateStr } = serverToday()
  const y = new Date(`${dateStr}T00:00:00Z`)
  y.setUTCDate(y.getUTCDate() - 1)
  const yesterdayStr = y.toISOString().slice(0, 10)
  const [rules, sources, timeZone, profiles] = await Promise.all([
    getDispatchRules(supabase, orgId),
    getFundingSourceRules(supabase, orgId),
    getOrgTimeZone(supabase, orgId),
    getSourceBillingProfiles(supabase, orgId).then(activeProfiles),
  ])
  const lateAfterMinutes = rules.lateAfterMinutes

  const { data, error } = await supabase
    .from("trips")
    .select(KPI_COLUMNS)
    .eq("org_id", orgId)
    .gte("appointment_date", yesterdayStr)
    .lte("appointment_date", dateStr)
    .limit(5000)

  const toMetric = (r: NonNullable<typeof data>[number]): MetricTrip => ({
    status: r.trip_status,
    driverId: r.driver_id,
    tripType: r.trip_type,
    apptCompleted: !!r.appt_completed,
    date: r.appointment_date,
    pickupTime: r.trip_time_only,
    returnDate: r.return_appointment_date,
    returnPickupTime: r.return_trip_time_only,
    actualTime: r.actual_time,
    mileage: r.mileage,
    perMile: r.charges_per_mile,
    fixed: r.fixed_charges,
    charge: r.funding_source ? (profileChargeForRow(r, profiles.get(r.funding_source))?.amount ?? null) : null,
  })
  const rows = data ?? []
  const now = Date.now()
  const ratesOf = (r: (typeof rows)[number]) => ratesForSource(r.funding_source ? sources.get(r.funding_source) : null, rules)
  const day = (d: string) => {
    const list = rows.filter((r) => r.appointment_date === d)
    return dayKpis(list.map(toMetric), now, lateAfterMinutes, list.map(ratesOf), timeZone)
  }
  return {
    data: {
      today: day(dateStr),
      yesterday: day(yesterdayStr),
      lateAfterMinutes,
    },
    error: error?.message,
  }
}

export type EarningsBlock = { currency: string; today: EarningsSummary; week: EarningsSummary; lifetime: EarningsSummary }

/** Earnings come from payment run lines (what drivers are owed), dated by trip date. */
export async function getEarningsBlock(orgId: number): Promise<Block<EarningsBlock | null>> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("payment_run_items")
    .select("trip_date, net_amount, paid_amount, is_paid, currency")
    .eq("org_id", orgId)
    .order("trip_date", { ascending: false })
    .limit(20000)
  if (error) return { data: null, error: error.message }
  const rows = data ?? []
  const { dateStr } = serverToday()
  return {
    data: {
      currency: rows[0]?.currency ?? "INR",
      today: summarizeEarnings(rows.filter((r) => r.trip_date?.slice(0, 10) === dateStr), null),
      week: summarizeEarnings(rows, rangeStartDate("7d")),
      lifetime: summarizeEarnings(rows, null),
    },
  }
}

export type ShiftBlock = { onShift: number; hoursToday: number; pullsToday: number }

export async function getShiftBlock(orgId: number): Promise<Block<ShiftBlock>> {
  const supabase = await createClient()
  const now = new Date()
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  // Start a day early so a shift that began last night is paired with today's pull-in.
  const since = new Date(dayStart.getTime() - 24 * 3_600_000).toISOString()
  const { data, error } = await supabase
    .from("pull_in_out_history")
    .select("driver_id, pull_type, time, odometer_reading")
    .eq("org_id", orgId)
    .gte("time", since)
    .not("time", "is", null)
    .order("time", { ascending: true })
    .limit(5000)
  if (error) return { data: { onShift: 0, hoursToday: 0, pullsToday: 0 }, error: error.message }
  const events = data ?? []
  const shifts = buildShifts(events)
  // A pull-out with no pull-in for over a day is a forgotten pull-in, not a live shift.
  const live = shifts.filter((s) => s.end != null || now.getTime() - new Date(s.start).getTime() < 24 * 3_600_000)
  return {
    data: {
      onShift: driversOnShift(live),
      hoursToday: hoursWorked(live, dayStart, now),
      pullsToday: events.filter((e) => e.time && new Date(e.time) >= dayStart).length,
    },
  }
}

export type AttentionBlock = {
  items: AttentionItem[]
  tickets: { id: number; subject: string; driverName: string }[]
  /** Latest requests drivers sent from the app (photo / document / detail changes, new uploads). */
  requests: DriverRequest[]
}

/** 42P01 / PGRST205: the table hasn't been created on this database yet: nothing to count, not an error. */
function realError(e: { code?: string; message: string } | null | undefined): string | undefined {
  if (!e || e.code === "42P01" || e.code === "PGRST205") return undefined
  return e.message
}

export async function getAttentionBlock(
  orgId: number,
  todayP: Promise<{ unassigned: number; needsAttention: number }>
): Promise<Block<AttentionBlock>> {
  const supabase = await createClient()
  const cutoff = expiryCutoff(new Date())
  const head = (table: string) => supabase.from(table as never).select("id", { count: "exact", head: true })
  const NEEDS_REVIEW = ["submitted", "change_requested"] as const

  const [docs, vehicleDocs, profile, tickets, declined, disputes, vehicles, licences, ticketRows] = await Promise.all([
    supabase
      .from("driver_documents")
      .select("id, driver_id, kind, review_status, updated_at, created_at")
      .eq("org_id", orgId)
      .in("review_status", NEEDS_REVIEW)
      .order("updated_at", { ascending: false })
      .limit(500),
    supabase
      .from("driver_vehicle_details")
      .select("id, driver_id, review_status, updated_at, created_at")
      .eq("org_id", orgId)
      .in("review_status", NEEDS_REVIEW)
      .order("updated_at", { ascending: false })
      .limit(500),
    supabase
      .from("profile_change_requests")
      .select("id, driver_id, field, created_at")
      .eq("org_id", orgId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(500),
    head("support_tickets").eq("org_id", orgId).in("status", ["open", "replied"]),
    head("trips_cancelled_by_users").eq("org_id", orgId).eq("is_resolved", false),
    head("trip_payout_disputes").eq("org_id", orgId).in("status", ["open", "under_review"]),
    head("vehicles").eq("org_id", orgId).not("in_active", "is", true).not("expiration", "is", null).lte("expiration", cutoff),
    head("drivers").eq("org_id", orgId).not("is_inactive", "is", true).not("license_expiry_date", "is", null).lte("license_expiry_date", cutoff),
    supabase
      .from("support_tickets")
      .select("id, subject, driver_id")
      .eq("org_id", orgId)
      .in("status", ["open", "replied"])
      .order("last_message_at", { ascending: false })
      .limit(3),
  ])

  const today = await todayP
  const results = [docs, vehicleDocs, profile, tickets, declined, disputes, vehicles, licences, ticketRows]
  const error = results.map((r) => realError(r.error)).find(Boolean)

  const docRows = docs.data ?? []
  const vehicleRows = vehicleDocs.data ?? []
  const profileRows = profile.data ?? []
  const names = await getDriverNames(orgId, [
    ...(ticketRows.data ?? []).map((t) => t.driver_id),
    ...docRows.map((d) => d.driver_id),
    ...vehicleRows.map((d) => d.driver_id),
    ...profileRows.map((d) => d.driver_id),
  ])
  const nameOf = (id: number) => names.get(id) ?? `Driver #${id}`
  const isChange = (r: { review_status: string }) => r.review_status === "change_requested"

  return {
    data: {
      items: attentionItems({
        documentsToReview: [...docRows, ...vehicleRows].filter((r) => !isChange(r)).length,
        documentChangeRequests: [...docRows, ...vehicleRows].filter(isChange).length,
        profileRequests: profileRows.length,
        ticketsNeedingReply: tickets.count ?? 0,
        unresolvedDeclined: declined.count ?? 0,
        unassignedToday: today.unassigned,
        lateTrips: today.needsAttention,
        openDisputes: disputes.count ?? 0,
        expiringVehicles: vehicles.count ?? 0,
        expiringLicences: licences.count ?? 0,
      }),
      tickets: (ticketRows.data ?? []).map((t) => ({
        id: t.id,
        subject: t.subject,
        driverName: nameOf(t.driver_id),
      })),
      requests: driverRequestFeed({ documents: docRows, vehicles: vehicleRows, profile: profileRows }, nameOf),
    },
    error,
  }
}

export type LastCompletedTrip = {
  id: number
  tripNumber: string
  date: string | null
  time: string | null
  passengerName: string
  driverName: string | null
}

export async function getLastCompletedTrip(orgId: number): Promise<Block<LastCompletedTrip | null>> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("trips")
    .select("id, trip_number, appointment_date, appointment_time_only, passenger_id, driver_id")
    .eq("org_id", orgId)
    .eq("trip_status", "completed")
    .order("appointment_date", { ascending: false })
    .order("appointment_time_only", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()
  if (error) return { data: null, error: error.message }
  if (!data) return { data: null }

  let passengerName = "—"
  if (data.passenger_id) {
    const { data: p } = await supabase.from("passengers").select("uuid").eq("id", data.passenger_id).eq("org_id", orgId).maybeSingle()
    if (p?.uuid) {
      const { data: u } = await supabase.from("users").select("name").eq("uuid", p.uuid).maybeSingle()
      passengerName = u?.name ?? `Passenger #${data.passenger_id}`
    }
  }
  const driverNames = data.driver_id ? await getDriverNames(orgId, [data.driver_id]) : new Map<number, string>()
  return {
    data: {
      id: data.id,
      tripNumber: data.trip_number ?? `#${data.id}`,
      date: data.appointment_date,
      time: data.appointment_time_only,
      passengerName,
      driverName: data.driver_id ? (driverNames.get(data.driver_id) ?? null) : null,
    },
  }
}
