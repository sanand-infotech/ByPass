import "server-only"

import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { TripStatus } from "@/lib/supabase/database.types"
import type { TripAddress } from "@/lib/data/trips"
import { parseAddress, parseLatLon } from "@/lib/data/schedule"
import {
  buildDayTimeline,
  dayWindow,
  type DaySummary,
  type Place,
  type PullEvent,
  type TimelineEntry,
  type TrackPoint,
} from "@/lib/track/day"
import { buildDayStops, localToIso, type DayStop, type StopAddress, type StopSummary, type StopTripInput } from "@/lib/track/stops"

// Ports TrackRecordController. Decisions vs. the Flutter source (see spec):
//  - Driver list is every driver in the org, including inactive ones (as Flutter).
//  - Trips for a driver+date have NO status filter (as Flutter), so cancelled and
//    pending trips appear. Whether that is intended is still an open question.
//  - A trip matching the date through a return leg is sorted and shown using the
//    leg that matched the date (Flutter always used the outbound leg).
//  - Recent-trips mode is sorted by time like the date view, so rail numbers and
//    map numbers agree (Flutter did not sort it).
//  - Breadcrumbs are read in full, page by page. Flutter stopped at 5000 rows.
//  - A failed breadcrumb read is reported as a failure, not as "no breadcrumbs".
//  - The planned-route line from the public OSRM demo server is NOT ported: it
//    sends trip pickup/drop coordinates to a third party. Needs a decision.
export const RECENT_TRIPS_LIMIT = 50
const CRUMB_PAGE_SIZE = 1000

export type LatLon = { lat: number; lon: number }
export type Crumb = LatLon & { at: string }

export type TrackRecordDriver = {
  id: number
  name: string
  onBreak: boolean
  live: LatLon | null
}

export type TrackRecordTrip = {
  id: number
  tripNumber: string
  tripStatus: TripStatus | null
  passengerName: string | null
  pickUpAddress: TripAddress
  dropOffAddress: TripAddress
  pickupLat: number | null
  pickupLon: number | null
  dropLat: number | null
  dropLon: number | null
  legDate: string | null
  legTime: string | null
  sortKey: string
}

/** "lat,lon" with the Flutter rules: rejects 0,0 and out-of-range values. */
function parseCoord(s: string | null): LatLon | null {
  if (!s) return null
  const [a, b] = s.split(",")
  const lat = Number(a)
  const lon = Number(b)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat === 0 && lon === 0) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}

export async function getTrackRecordDrivers(orgId: number): Promise<TrackRecordDriver[]> {
  const supabase = await createClient()

  const { data: drivers } = await supabase
    .from("drivers")
    .select("id, uuid, on_break, last_location")
    .eq("org_id", orgId)

  if (!drivers || drivers.length === 0) return []

  const uuids = [...new Set(drivers.map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }
  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))

  return drivers
    .map((d) => ({
      id: d.id,
      name: (d.uuid && nameByUuid.get(d.uuid)) || `Driver #${d.id}`,
      onBreak: !!d.on_break,
      live: parseCoord(d.last_location),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

type Leg = { date: string | null; time: string | null }

/** The leg that places the trip on the given date. With no date (recent mode),
 * the outbound appointment leg is used first, as in Flutter. */
function pickLeg(
  r: {
    appointment_date: string | null
    appointment_time_only: string | null
    trip_date: string | null
    trip_time_only: string | null
    return_appointment_date: string | null
    return_appointment_time_only: string | null
    return_trip_date: string | null
    return_trip_time_only: string | null
  },
  dateStr: string | null
): Leg {
  const legs: Leg[] = [
    { date: r.appointment_date, time: r.appointment_time_only },
    { date: r.trip_date, time: r.trip_time_only },
    { date: r.return_appointment_date, time: r.return_appointment_time_only },
    { date: r.return_trip_date, time: r.return_trip_time_only },
  ]
  if (dateStr) {
    const match = legs.find((l) => l.date === dateStr)
    if (match) return match
  }
  return legs.find((l) => l.date) ?? { date: null, time: null }
}

/** Sortable "date time". Trips with no time sort after timed trips on the same day. */
function sortKeyOf(leg: Leg) {
  return `${leg.date ?? "9999-12-31"} ${leg.time ?? "99:99:99"}`
}

/** dateStr = null means recent mode: the 50 most recent trips by appointment date. */
export async function getDriverTrips(
  orgId: number,
  driverId: number,
  dateStr: string | null
): Promise<TrackRecordTrip[]> {
  const supabase = await createClient()

  let query = supabase
    .from("trips")
    .select(
      "id, trip_number, trip_status, passenger_id, pick_up_address, drop_off_address, pickup_latlong, drop_latlong, appointment_date, appointment_time_only, trip_date, trip_time_only, return_appointment_date, return_appointment_time_only, return_trip_date, return_trip_time_only"
    )
    .eq("org_id", orgId)
    .eq("driver_id", driverId)

  if (dateStr) {
    query = query.or(
      `appointment_date.eq.${dateStr},trip_date.eq.${dateStr},` +
        `return_appointment_date.eq.${dateStr},return_trip_date.eq.${dateStr}`
    )
  } else {
    query = query.order("appointment_date", { ascending: false }).limit(RECENT_TRIPS_LIMIT)
  }

  const { data: rows } = await query
  if (!rows || rows.length === 0) return []

  const passengerIds = [...new Set(rows.map((r) => r.passenger_id).filter((v): v is number => v != null))]
  const { data: passengers } = passengerIds.length
    ? await supabase.from("passengers").select("id, uuid").in("id", passengerIds)
    : { data: [] }
  const uuids = [...new Set((passengers ?? []).map((p) => p.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const uuidByPassengerId = new Map((passengers ?? []).map((p) => [p.id, p.uuid]))

  const trips = rows.map((r) => {
    const pickup = parseLatLon(r.pickup_latlong)
    const drop = parseLatLon(r.drop_latlong)
    const leg = pickLeg(r, dateStr)
    const passengerUuid = r.passenger_id ? uuidByPassengerId.get(r.passenger_id) : null
    return {
      id: r.id,
      tripNumber: r.trip_number ?? "",
      tripStatus: r.trip_status,
      passengerName: (passengerUuid && nameByUuid.get(passengerUuid)) || null,
      pickUpAddress: parseAddress(r.pick_up_address),
      dropOffAddress: parseAddress(r.drop_off_address),
      pickupLat: pickup.lat,
      pickupLon: pickup.lon,
      dropLat: drop.lat,
      dropLon: drop.lon,
      legDate: leg.date,
      legTime: leg.time,
      sortKey: sortKeyOf(leg),
    }
  })

  return trips.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
}

/** Every breadcrumb for one trip, read page by page in recorded order. */
export async function getTripBreadcrumbs(
  tripId: number
): Promise<{ points: Crumb[]; failed: boolean }> {
  const supabase = await createClient()
  const points: Crumb[] = []

  for (let from = 0; ; from += CRUMB_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("trip_routes")
      .select("created_at, lat_lon")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + CRUMB_PAGE_SIZE - 1)

    if (error) return { points: [], failed: true }
    if (!data || data.length === 0) break

    for (const r of data) {
      const c = parseCoord(r.lat_lon)
      if (c) points.push({ ...c, at: r.created_at })
    }
    if (data.length < CRUMB_PAGE_SIZE) break
  }

  return { points, failed: false }
}

function distanceKm(a: LatLon, b: LatLon) {
  const R = 6371
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Flutter's stats: summed haversine distance and elapsed minutes first→last. */
export function routeStats(points: Crumb[]) {
  let km = 0
  for (let i = 1; i < points.length; i++) km += distanceKm(points[i - 1], points[i])
  const minutes =
    points.length > 1
      ? Math.round((new Date(points[points.length - 1].at).getTime() - new Date(points[0].at).getTime()) / 60000)
      : 0
  return { km, mi: km * 0.621371, minutes }
}

/* ------------------------------ Whole-day track ------------------------------ */

export type DriverDayTrack = {
  timeline: TimelineEntry[]
  summary: DaySummary
  trips: Array<{ id: number; tripNumber: string; passengerName: string | null; pickup: LatLon | null; drop: LatLon | null }>
  /** Every pickup and drop-off of the day in served order, with arrival times. */
  stops: DayStop[]
  stopSummary: StopSummary
  /** False when the database has no driver_location_history table yet: only trip breadcrumbs are shown. */
  historyAvailable: boolean
  failed: boolean
}

const DAY_PAGE = 1000
const DAY_MAX_POINTS = 20_000

/**
 * One driver's whole day: every position the app reported while online
 * (driver_location_history), the trip breadcrumbs (trip_routes) and the
 * pull-out / pull-in records, turned into a timeline of drives, stops and
 * breaks. `utcOffsetMinutes` is the viewer's, so "the day" is their local day.
 */
export async function getDriverDay(
  orgId: number,
  driverId: number,
  date: string,
  utcOffsetMinutes: number
): Promise<DriverDayTrack> {
  const supabase = await createClient()
  const { start, end } = dayWindow(date, utcOffsetMinutes)
  const localDates = [...new Set([start.slice(0, 10), date, end.slice(0, 10)])]

  const trips = (await Promise.all(localDates.map((d) => getDriverTrips(orgId, driverId, d)))).flat()
  const tripById = new Map(trips.map((t) => [t.id, t]))
  const tripIds = [...tripById.keys()]

  async function readAll<T>(read: (from: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message: string } | null }>) {
    const rows: T[] = []
    for (let from = 0; from < DAY_MAX_POINTS; from += DAY_PAGE) {
      const { data, error } = await read(from)
      if (error) return { rows, error }
      rows.push(...(data ?? []))
      if (!data || data.length < DAY_PAGE) break
    }
    return { rows, error: null }
  }

  const [history, crumbs, pulls] = await Promise.all([
    readAll((from) =>
      supabase
        .from("driver_location_history")
        .select("recorded_at, lat, lon, on_break")
        .eq("org_id", orgId)
        .eq("driver_id", driverId)
        .gte("recorded_at", start)
        .lt("recorded_at", end)
        .order("recorded_at", { ascending: true })
        .range(from, from + DAY_PAGE - 1)
    ),
    tripIds.length
      ? readAll((from) =>
          supabase
            .from("trip_routes")
            .select("trip_id, created_at, lat_lon")
            .in("trip_id", tripIds)
            .gte("created_at", start)
            .lt("created_at", end)
            .order("created_at", { ascending: true })
            .range(from, from + DAY_PAGE - 1)
        )
      : Promise.resolve({ rows: [] as Array<{ trip_id: number | null; created_at: string; lat_lon: string | null }>, error: null }),
    // lat_lon / address / vehicle_id come from later migrations: read them only where they exist.
    selectWithOptionalColumns<{
      time: string | null
      pull_type: string | null
      odometer_reading: string | null
      lat_lon?: string | null
      address?: string | null
      vehicle_id?: number | null
    }>(
      (columns) =>
        supabase
          .from("pull_in_out_history")
          .select(columns)
          .eq("org_id", orgId)
          .eq("driver_id", driverId)
          .gte("time", start)
          .lt("time", end)
          .order("time", { ascending: true }),
      ["time", "pull_type", "odometer_reading"],
      ["lat_lon", "address", "vehicle_id"]
    ),
  ])

  // 42P01 / PGRST205: the history table doesn't exist on this database yet.
  const missingTable = history.error?.code === "42P01" || history.error?.code === "PGRST205"
  const failed = (!!history.error && !missingTable) || !!crumbs.error || !!pulls.error

  const vehicleIds = [...new Set((pulls.data ?? []).map((p) => p.vehicle_id).filter((v): v is number => v != null))]
  const { data: vehicles } = vehicleIds.length
    ? await supabase.from("vehicles").select("id, name, license_plate").eq("org_id", orgId).in("id", vehicleIds)
    : { data: [] as Array<{ id: number; name: string | null; license_plate: string | null }> }
  const vehicleName = new Map((vehicles ?? []).map((v) => [v.id, [v.name, v.license_plate].filter(Boolean).join(" · ") || `Vehicle #${v.id}`]))

  const points: TrackPoint[] = [
    ...history.rows.map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), at: r.recorded_at, onBreak: !!r.on_break })),
    ...crumbs.rows.flatMap((r) => {
      const c = parseCoord(r.lat_lon)
      return c ? [{ ...c, at: r.created_at, tripId: r.trip_id ?? null }] : []
    }),
  ]
  // Breadcrumbs carry no break flag: take it from the nearest history point before them.
  points.sort((a, b) => a.at.localeCompare(b.at))
  let lastBreak = false
  for (const p of points) {
    if (p.tripId == null) lastBreak = !!p.onBreak
    else p.onBreak = lastBreak
  }

  const pullEvents: PullEvent[] = (pulls.data ?? []).flatMap((p) => {
    if (!p.time || (p.pull_type !== "pullOut" && p.pull_type !== "pullIn")) return []
    const c = parseCoord(p.lat_lon ?? null)
    return [
      {
        at: p.time,
        type: p.pull_type,
        lat: c?.lat ?? null,
        lon: c?.lon ?? null,
        address: p.address?.trim() || null,
        odometer: p.odometer_reading,
        vehicle: p.vehicle_id != null ? (vehicleName.get(p.vehicle_id) ?? null) : null,
      },
    ]
  })

  const places: Place[] = trips.flatMap((t) => [
    ...(t.pickupLat != null && t.pickupLon != null
      ? [{ lat: t.pickupLat, lon: t.pickupLon, label: `Pickup · trip ${t.tripNumber || t.id}` }]
      : []),
    ...(t.dropLat != null && t.dropLon != null
      ? [{ lat: t.dropLat, lon: t.dropLon, label: `Drop-off · trip ${t.tripNumber || t.id}` }]
      : []),
  ])
  for (const p of pullEvents) {
    if (p.lat != null && p.lon != null && p.address) places.push({ lat: p.lat, lon: p.lon, label: p.address })
  }

  const { entries, summary } = buildDayTimeline(points, pullEvents, places)
  const stopTrips = await getStopTrips(supabase, orgId, trips, date, utcOffsetMinutes)
  const { stops, summary: stopSummary } = buildDayStops(stopTrips, points, date, utcOffsetMinutes)
  return {
    timeline: entries,
    summary,
    stops,
    stopSummary,
    trips: trips.map((t) => ({
      id: t.id,
      tripNumber: t.tripNumber,
      passengerName: t.passengerName,
      pickup: t.pickupLat != null && t.pickupLon != null ? { lat: t.pickupLat, lon: t.pickupLon } : null,
      drop: t.dropLat != null && t.dropLon != null ? { lat: t.dropLat, lon: t.dropLon } : null,
    })),
    historyAvailable: !missingTable,
    failed,
  }
}

function stopAddress(a: TripAddress): StopAddress {
  if (!a) return null
  const line1 = a.street?.trim() || ""
  const line2 = [a.city?.trim(), [a.state?.trim(), a.zipcode?.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  if (!line1 && !line2) return null
  return { line1: line1 || line2, line2: line1 ? line2 || null : null }
}

/** trips.actual_time values: ISO, epoch, or a local "HH:MM" on the day viewed. */
function actualIso(v: unknown, date: string, utcOffsetMinutes: number): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString()
  if (typeof v !== "string" || !v.trim()) return null
  if (/^\d{1,2}:\d{2}/.test(v.trim())) return localToIso(date, v.trim(), utcOffsetMinutes)
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

/** The legs of each trip that fall on the day, with the app's recorded times. */
async function getStopTrips(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: number,
  trips: TrackRecordTrip[],
  date: string,
  utcOffsetMinutes: number
): Promise<StopTripInput[]> {
  if (trips.length === 0) return []
  const { data } = await supabase
    .from("trips")
    .select(
      "id, space_type, no_show_at, actual_time, trip_date, trip_time_only, appointment_date, appointment_time_only, return_trip_date, return_trip_time_only, return_appointment_date, return_appointment_time_only"
    )
    .eq("org_id", orgId)
    .in(
      "id",
      trips.map((t) => t.id)
    )
  const extra = new Map((data ?? []).map((r) => [r.id, r]))

  const seen = new Set<number>()
  return trips.flatMap((t) => {
    const r = extra.get(t.id)
    if (!r || seen.has(t.id)) return []
    seen.add(t.id)
    const actual = r.actual_time && typeof r.actual_time === "object" && !Array.isArray(r.actual_time) ? (r.actual_time as Record<string, unknown>) : {}
    const legActual = (k: "pickup" | "return") => {
      const v = actual[k]
      const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
      return {
        pickup: actualIso(o.pickup, date, utcOffsetMinutes),
        drop: actualIso(o.drop, date, utcOffsetMinutes),
      }
    }
    const on = (d: string | null) => d === date
    const legs: StopTripInput["legs"] = []
    if (on(r.trip_date) || on(r.appointment_date)) {
      const a = legActual("pickup")
      legs.push({
        leg: "appt",
        pickupTime: on(r.trip_date) ? r.trip_time_only : null,
        dropTime: on(r.appointment_date) ? r.appointment_time_only : null,
        actualPickup: a.pickup,
        actualDrop: a.drop,
      })
    }
    if (on(r.return_trip_date) || on(r.return_appointment_date)) {
      const a = legActual("return")
      legs.push({
        leg: "return",
        pickupTime: on(r.return_trip_date) ? r.return_trip_time_only : null,
        dropTime: on(r.return_appointment_date) ? r.return_appointment_time_only : null,
        actualPickup: a.pickup,
        actualDrop: a.drop,
      })
    }
    if (legs.length === 0) return []
    return [
      {
        id: t.id,
        tripNumber: t.tripNumber || String(t.id),
        status: t.tripStatus,
        passengerName: t.passengerName,
        spaceType: r.space_type,
        noShowAt: r.no_show_at,
        pickup: t.pickupLat != null && t.pickupLon != null ? { lat: t.pickupLat, lon: t.pickupLon } : null,
        drop: t.dropLat != null && t.dropLon != null ? { lat: t.dropLat, lon: t.dropLon } : null,
        pickupAddress: stopAddress(t.pickUpAddress),
        dropAddress: stopAddress(t.dropOffAddress),
        legs,
      },
    ]
  })
}
