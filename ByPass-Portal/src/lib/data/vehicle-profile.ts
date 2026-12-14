import "server-only"

import { getDriverNames } from "@/lib/data/driver-names"
import { getVehicleOdometerHistory } from "@/lib/shifts/vehicle-odometer"
import { parseOdometer } from "@/lib/shifts/odometer"
import { createClient } from "@/lib/supabase/server"
import { buildShifts, shiftDays, summarizeDrivers, type DriverUsage } from "@/lib/vehicles/history"
import { pickVehiclePaperwork } from "@/lib/vehicles/paperwork"
import { isMissingTableError } from "@/lib/api/db-errors"
import { missingColumn } from "@/lib/supabase/optional-columns"

type Section<T> = { data: T; error?: string }

export type VehicleCore = {
  id: number
  name: string | null
  make: string | null
  model: string | null
  color: string | null
  year: string | null
  vin: string | null
  licensePlate: string | null
  expiration: string | null
  inActive: boolean
  vehicleGroup: string | null
  capacityType: string | null
  masVehicleType: string | null
  smartphoneLogin: string | null
  logisticCare: string | null
  others: string | null
  comment: string | null
  driverId: number | null
  createdAt: string
}

export type OdometerSummary = {
  last: { odometer: number; time: string | null; driverName: string } | null
  totalKm: number | null
  readings: number
  items: { id: number; type: string | null; odometer: string; time: string | null; driverName: string; address: string | null }[]
}

export type DriverHistoryEntry = DriverUsage & { name: string; isCurrent: boolean }

/** Paperwork that belongs to the vehicle. Each item says which driver provided it. */
export type VehicleDocs = {
  documents: {
    id: number
    kind: string
    status: string
    note: string | null
    updatedAt: string
    storagePath: string
    providedBy: string
    providedById: number
  }[]
  paperwork: {
    status: string
    note: string | null
    registration: string | null
    engine: string | null
    model: string | null
    policy: string | null
    insurer: string | null
    insuranceExpiry: string | null
    providedBy: string
    providedById: number
    updatedAt: string
  } | null
  /** Newer submissions from drivers that the office hasn't verified yet (the verified version is shown). */
  pendingUpdates: number
  /** False on databases without vehicle-owned paperwork: then it is the assigned driver's paperwork. */
  ownedByVehicle: boolean
} | null

/** Which driver had this vehicle and when. */
export type VehicleAssignment = {
  id: number
  driverId: number
  driverName: string
  assignedAt: string
  unassignedAt: string | null
  source: string
  assignedBy: string | null
}

export type VehicleTrip = {
  id: number
  tripNumber: string
  date: string | null
  status: string | null
  passengerName: string
  driverName: string
  source: "payment" | "shift"
}

export type VehicleTrips = {
  trips: VehicleTrip[]
  passengerCount: number
  topPassengers: { name: string; trips: number }[]
}

export type VehicleEarnings = { lines: number; net: number; currency: string } | null

export type VehicleProfile = {
  vehicle: VehicleCore
  currentDriverName: string | null
  odometer: Section<OdometerSummary>
  drivers: Section<DriverHistoryEntry[]>
  docs: Section<VehicleDocs>
  assignments: Section<VehicleAssignment[]>
  trips: Section<VehicleTrips>
  earnings: Section<VehicleEarnings>
}

const round2 = (n: number) => Math.round(n * 100) / 100

export async function getVehicleProfile(orgId: number, vehicleId: number): Promise<VehicleProfile | null> {
  const supabase = await createClient()
  const { data: v } = await supabase
    .from("vehicles")
    .select(
      "id, created_at, name, make, model, color, year, vin, license_plate, expiration, in_active, vehicle_group, capacity_type, mas_vehicle_type, smartphone_login, logistic_care, others, comment, driver_id"
    )
    .eq("id", vehicleId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (!v) return null

  const vehicle: VehicleCore = {
    id: v.id,
    name: v.name,
    make: v.make,
    model: v.model,
    color: v.color,
    year: v.year,
    vin: v.vin,
    licensePlate: v.license_plate,
    expiration: v.expiration,
    inActive: !!v.in_active,
    vehicleGroup: v.vehicle_group,
    capacityType: v.capacity_type,
    masVehicleType: v.mas_vehicle_type,
    smartphoneLogin: v.smartphone_login,
    logisticCare: v.logistic_care,
    others: v.others,
    comment: v.comment,
    driverId: v.driver_id,
    createdAt: v.created_at,
  }

  async function loadDocs(): Promise<Section<VehicleDocs>> {
    const detailCols =
      "id, driver_id, review_status, review_note, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, created_at, updated_at"
    const docCols = "id, driver_id, kind, review_status, review_note, created_at, updated_at, storage_path"
    // Paperwork recorded against this vehicle, whoever provided it.
    let [p, d] = await Promise.all([
      supabase.from("driver_vehicle_details").select(detailCols).eq("org_id", orgId).eq("vehicle_id", vehicleId),
      supabase.from("driver_documents").select(docCols).eq("org_id", orgId).eq("vehicle_id", vehicleId).eq("kind", "vehicle_registration"),
    ])
    const ownedByVehicle = missingColumn(p.error) !== "vehicle_id" && missingColumn(d.error) !== "vehicle_id"
    // Paperwork the assigned driver gave before it was linked to a vehicle (or an older database).
    if (vehicle.driverId && (!ownedByVehicle || ((p.data ?? []).length === 0 && (d.data ?? []).length === 0))) {
      let pq = supabase.from("driver_vehicle_details").select(detailCols).eq("org_id", orgId).eq("driver_id", vehicle.driverId)
      let dq = supabase
        .from("driver_documents")
        .select(docCols)
        .eq("org_id", orgId)
        .eq("driver_id", vehicle.driverId)
        .eq("kind", "vehicle_registration")
      if (ownedByVehicle) {
        pq = pq.is("vehicle_id", null)
        dq = dq.is("vehicle_id", null)
      }
      ;[p, d] = await Promise.all([pq, dq])
    }
    const detailRows = p.data ?? []
    const docRows = d.data ?? []
    const shown = pickVehiclePaperwork(detailRows)
    const shownDoc = pickVehiclePaperwork(docRows)
    const pendingUpdates = [...detailRows, ...docRows].filter(
      (r) => r.review_status === "submitted" && r.id !== shown?.id && r.id !== shownDoc?.id
    ).length
    const providers = await getDriverNames(orgId, [...detailRows, ...docRows].map((r) => r.driver_id))
    const who = (id: number) => providers.get(id) ?? `Driver #${id}`
    if (!shown && docRows.length === 0) return { data: null, error: p.error?.message ?? d.error?.message }
    return {
      data: {
        documents: [...docRows]
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
          .map((r) => ({
            id: r.id,
            kind: r.kind,
            status: r.review_status,
            note: r.review_note,
            updatedAt: r.updated_at,
            storagePath: r.storage_path,
            providedBy: who(r.driver_id),
            providedById: r.driver_id,
          })),
        paperwork: shown
          ? {
              status: shown.review_status,
              note: shown.review_note,
              registration: shown.registration_number,
              engine: shown.engine_number,
              model: shown.model,
              policy: shown.insurance_policy_number,
              insurer: shown.insurer,
              insuranceExpiry: shown.insurance_expiry,
              providedBy: who(shown.driver_id),
              providedById: shown.driver_id,
              updatedAt: shown.updated_at,
            }
          : null,
        pendingUpdates,
        ownedByVehicle,
      },
      error: p.error?.message ?? d.error?.message,
    }
  }

  async function loadAssignments(): Promise<Section<VehicleAssignment[]>> {
    const { data, error } = await supabase
      .from("vehicle_driver_assignments")
      .select("id, driver_id, assigned_at, unassigned_at, source, assigned_by")
      .eq("org_id", orgId)
      .eq("vehicle_id", vehicleId)
      .order("assigned_at", { ascending: false })
      .limit(200)
    if (error) {
      return isMissingTableError(error)
        ? { data: [], error: "Assignment history is not enabled in this database yet." }
        : { data: [], error: error.message }
    }
    const rows = data ?? []
    const [names, users] = await Promise.all([
      getDriverNames(orgId, rows.map((r) => r.driver_id)),
      (async () => {
        const ids = [...new Set(rows.map((r) => r.assigned_by).filter((v): v is number => v != null))]
        if (!ids.length) return new Map<number, string>()
        const { data: us } = await supabase.from("users").select("id, name").in("id", ids)
        return new Map((us ?? []).map((u) => [u.id, u.name ?? `User #${u.id}`]))
      })(),
    ])
    return {
      data: rows.map((r) => ({
        id: r.id,
        driverId: r.driver_id,
        driverName: names.get(r.driver_id) ?? `Driver #${r.driver_id}`,
        assignedAt: r.assigned_at,
        unassignedAt: r.unassigned_at,
        source: r.source,
        assignedBy: r.assigned_by != null ? (users.get(r.assigned_by) ?? null) : null,
      })),
    }
  }
  async function loadEarnings(): Promise<Section<VehicleEarnings>> {
      const { data, error } = await supabase
        .from("payment_run_items")
        .select("net_amount, currency")
        .eq("org_id", orgId)
        .eq("vehicle_id", vehicleId)
        .limit(10000)
      if (error) return { data: null, error: error.message }
      const rows = data ?? []
      return {
        data: { lines: rows.length, net: round2(rows.reduce((a, r) => a + Number(r.net_amount ?? 0), 0)), currency: rows[0]?.currency ?? "INR" },
      }
      }

  // Odometer history goes through an org-scoped DB function: RLS hides other drivers' rows.
  async function loadTrips(): Promise<Section<VehicleTrips>> {
      const empty: VehicleTrips = { trips: [], passengerCount: 0, topPassengers: [] }
      // (a) trips paid out for this vehicle, (b) trips run by its drivers on days it was out.
      const { data: items, error: itemsErr } = await paidItemsP
      const paidTripIds = new Set((items ?? []).map((i) => i.trip_id as number))

      const days = shiftDays(shifts)
      const driverIds = [...days.keys()]
      const allDays = [...days.values()].flatMap((s) => [...s]).sort()
      const columns = "id, trip_number, appointment_date, trip_status, passenger_id, driver_id"
      const [byPayment, byShift] = await Promise.all([
        paidTripIds.size
          ? supabase.from("trips").select(columns).eq("org_id", orgId).in("id", [...paidTripIds])
          : Promise.resolve({ data: [], error: null }),
        driverIds.length && allDays.length
          ? supabase
              .from("trips")
              .select(columns)
              .eq("org_id", orgId)
              .in("driver_id", driverIds)
              .gte("appointment_date", allDays[0])
              .lte("appointment_date", allDays[allDays.length - 1])
              .limit(1000)
          : Promise.resolve({ data: [], error: null }),
      ])
      const error = itemsErr?.message ?? byPayment.error?.message ?? byShift.error?.message

      type TripRow = { id: number; trip_number: string | null; appointment_date: string | null; trip_status: string | null; passenger_id: number | null; driver_id: number | null }
      const picked = new Map<number, { row: TripRow; source: "payment" | "shift" }>()
      for (const r of (byPayment.data ?? []) as TripRow[]) picked.set(r.id, { row: r, source: "payment" })
      for (const r of (byShift.data ?? []) as TripRow[]) {
        if (picked.has(r.id)) continue
        const day = r.appointment_date?.slice(0, 10)
        if (r.driver_id != null && day && days.get(r.driver_id)?.has(day)) picked.set(r.id, { row: r, source: "shift" })
      }
      if (picked.size === 0) return { data: empty, error }

      const rows = [...picked.values()].sort((a, b) => (b.row.appointment_date ?? "").localeCompare(a.row.appointment_date ?? ""))
      const tripDriversP = getDriverNames(orgId, rows.map((r) => r.row.driver_id).filter((x): x is number => x != null))
      const passengerIds = [...new Set(rows.map((r) => r.row.passenger_id).filter((x): x is number => x != null))]
      const { data: ps } = passengerIds.length
        ? await supabase.from("passengers").select("id, uuid").eq("org_id", orgId).in("id", passengerIds)
        : { data: [] }
      const uuids = (ps ?? []).map((p) => p.uuid).filter((u): u is string => !!u)
      const { data: us } = uuids.length ? await supabase.from("users").select("uuid, name").in("uuid", uuids) : { data: [] }
      const userName = new Map((us ?? []).map((u) => [u.uuid, u.name]))
      const passengerName = new Map((ps ?? []).map((p) => [p.id, (p.uuid && userName.get(p.uuid)) || `Passenger #${p.id}`]))
      const tripDrivers = await tripDriversP

      const all: VehicleTrip[] = rows.map(({ row, source }) => ({
        id: row.id,
        tripNumber: row.trip_number ?? `#${row.id}`,
        date: row.appointment_date,
        status: row.trip_status,
        passengerName: row.passenger_id != null ? (passengerName.get(row.passenger_id) ?? `Passenger #${row.passenger_id}`) : "—",
        driverName: row.driver_id != null ? (tripDrivers.get(row.driver_id) ?? `Driver #${row.driver_id}`) : "—",
        source,
      }))
      const counts = new Map<string, number>()
      for (const t of all) if (t.passengerName !== "—") counts.set(t.passengerName, (counts.get(t.passengerName) ?? 0) + 1)
      return {
        data: {
          trips: all.slice(0, 50),
          passengerCount: counts.size,
          topPassengers: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name, trips: n })),
        },
        error,
      }
      }

  // Everything that only needs the vehicle row starts now, in parallel with the history query.
  const historyP = getVehicleOdometerHistory(supabase, vehicleId, 200)
  const paidItemsP = supabase
    .from("payment_run_items")
    .select("trip_id")
    .eq("org_id", orgId)
    .eq("vehicle_id", vehicleId)
    .not("trip_id", "is", null)
    .limit(500)
  const docsP = loadDocs()
  const assignmentsP = loadAssignments()
  const earningsP = loadEarnings()
  const history = await historyP
  const events = history.items
  const shifts = buildShifts(events)
  const usage = summarizeDrivers(events)
  const tripsP = loadTrips() // only needs the shifts: runs while driver names load
  const names = await getDriverNames(orgId, [...usage.map((u) => u.driverId), ...(vehicle.driverId ? [vehicle.driverId] : [])])
  const nameOf = (id: number | null) => (id == null ? "Unknown driver" : (names.get(id) ?? `Driver #${id}`))

  const odometer: Section<OdometerSummary> = (() => {
    if (history.error) {
      const missing = /42883|pgrst202|does not exist/i.test(`${history.error.code ?? ""} ${history.error.message}`)
      return {
        data: { last: null, totalKm: null, readings: 0, items: [] },
        error: missing ? "Odometer tracking is not enabled in this database yet." : history.error.message,
      }
    }
    const valued = events.map((e) => ({ e, n: parseOdometer(e.odometer_reading) })).filter((x) => x.n != null)
    const nums = valued.map((x) => x.n as number)
    return {
      data: {
        last: valued[0]
          ? { odometer: valued[0].n as number, time: valued[0].e.time, driverName: nameOf(valued[0].e.driver_id) }
          : null,
        totalKm: nums.length >= 2 ? Math.round((Math.max(...nums) - Math.min(...nums)) * 10) / 10 : null,
        readings: events.length,
        items: events.slice(0, 30).map((e) => ({
          id: e.id,
          type: e.pull_type,
          odometer: e.odometer_reading ?? "—",
          time: e.time,
          driverName: nameOf(e.driver_id),
          address: e.address,
        })),
      },
    }
  })()

  const drivers: Section<DriverHistoryEntry[]> = {
    data: usage.map((u) => ({ ...u, name: nameOf(u.driverId), isCurrent: u.driverId === vehicle.driverId })),
    error: odometer.error,
  }
  // The assigned driver may not have recorded a reading yet.
  if (vehicle.driverId && !drivers.data.some((d) => d.isCurrent)) {
    drivers.data.unshift({
      driverId: vehicle.driverId,
      firstUsed: "",
      lastUsed: "",
      readings: 0,
      kmDriven: null,
      isLatest: false,
      name: nameOf(vehicle.driverId),
      isCurrent: true,
    })
  }

  const [docs, assignments, trips, earnings] = await Promise.all([
    docsP,
    assignmentsP,
    tripsP,
    earningsP,
  ])

  return {
    vehicle,
    currentDriverName: vehicle.driverId ? nameOf(vehicle.driverId) : null,
    odometer,
    drivers,
    docs,
    assignments,
    trips,
    earnings,
  }
}
