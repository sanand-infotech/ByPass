"use server"

import { z } from "zod"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { loadDispatchDay } from "@/lib/data/dispatch-day"
import { getDispatchRules } from "@/lib/data/dispatch-settings"
import { readOrgMetrics } from "@/lib/data/org-metrics"
import { planPickup, roadKey, type PlanDriver, type RoadTable } from "@/lib/dispatch/auto-assign"
import { fromMinutes, loadMinutes, ROAD_FACTOR, straightMiles, toMinutes } from "@/lib/dispatch/rules"
import { hasMapServiceCredentials, olaDirections, olaDistanceMatrix } from "@/lib/ola-maps/client"
import { createClient } from "@/lib/supabase/server"
import { parsePoint, type LatLon } from "@/lib/trips/suggestions"

// "Closest driver" pickup times on the New trip form (Dispatch Rules -> Pickup times). Reads only.

const MAP_TIMEOUT_MS = 6000
/** Driver positions measured by road, nearest first; the rest keep the estimate. */
const MAX_ORIGINS = 25

const point = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
const time = z.string().regex(/^\d{2}:\d{2}$/)
const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  appointmentTime: time,
  pickup: point,
  dropoff: point,
  spaceType: z.enum(["amb", "wch", "str", "brk"]),
  /** Round trips: the driver must be free for the way back too. */
  returnTime: time.nullable(),
  round: z.boolean(),
  /** Editing: the trip itself doesn't count as keeping its driver busy. */
  excludeTripId: z.number().int().positive().nullable(),
})

export type PickupPlanInput = z.input<typeof schema>

export type PickupPlanResult =
  | {
      ok: true
      /** "HH:MM" that gets the passenger there as early as the org wants; null when it falls before midnight. */
      pickupTime: string | null
      /** Distances are in miles, like everywhere in the database; the form shows the org's unit. */
      ride: { miles: number; minutes: number; byRoad: boolean }
      arriveEarlyMinutes: number
      loadMinutes: number
      garageSet: boolean
      /** Drivers who get the passenger there on time, closest first. */
      options: {
        driverId: number
        name: string
        pickupTime: string
        miles: number | null
        minutes: number | null
        fromLabel: string
        capabilityUnknown: boolean
      }[]
      unavailable: { driverId: number; reason: string }[]
    }
  | { ok: false; error: string }

/** A map lookup that is slow or fails only costs accuracy: the estimate is used instead. */
async function orNull<T>(work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MAP_TIMEOUT_MS)
  })
  try {
    return await Promise.race([work.catch(() => null), timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** Road miles and minutes to the pickup from everywhere a driver could be coming from. */
async function roadToPickup(drivers: PlanDriver[], pickup: string, target: LatLon): Promise<RoadTable> {
  const road: RoadTable = new Map()
  const places = new Set<string>()
  for (const d of drivers) {
    if (d.start) places.add(d.start)
    for (const t of d.trips) {
      if (t.dropPoint) places.add(t.dropPoint)
      if (t.tripType === "round" && t.pickupPoint) places.add(t.pickupPoint)
    }
  }
  const origins = [...places]
    .flatMap((raw) => {
      const at = parsePoint(raw)
      const miles = straightMiles(raw, pickup)
      return at && miles != null ? [{ raw, at, miles }] : []
    })
    .sort((a, b) => a.miles - b.miles)
    .slice(0, MAX_ORIGINS)
  if (!origins.length) return road
  const matrix = await orNull(olaDistanceMatrix(origins.map((o) => o.at), [target]))
  origins.forEach((o, i) => {
    const cell = matrix?.rows[i]?.[0]
    if (cell?.status === "OK") road.set(roadKey(o.raw, pickup), { miles: cell.distanceMiles, minutes: Math.ceil(cell.durationSeconds / 60) })
  })
  return road
}

/** The pickup time for an appointment and the drivers who can make it, closest first. */
export async function suggestPickupPlanAction(raw: PickupPlanInput): Promise<PickupPlanResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to plan trips." }
  const parsed = schema.safeParse(raw)
  const appointment = parsed.success ? toMinutes(parsed.data.appointmentTime) : null
  if (!parsed.success || appointment == null) return { ok: false, error: "Check the appointment time and addresses." }
  const v = parsed.data
  const supabase = await createClient()
  const [rules, metrics] = await Promise.all([getDispatchRules(supabase, user.orgId), readOrgMetrics(supabase, user.orgId)])
  const pickup = `${v.pickup.lat},${v.pickup.lon}`
  const dropoff = `${v.dropoff.lat},${v.dropoff.lon}`
  const maps = hasMapServiceCredentials()

  const [day, route] = await Promise.all([
    loadDispatchDay(supabase, user.orgId, v.date, rules, { excludeTripId: v.excludeTripId ?? undefined }),
    maps ? orNull(olaDirections(v.pickup, v.dropoff)) : null,
  ])
  if (!day.ok) return day
  const estimated = (straightMiles(pickup, dropoff) ?? 0) * ROAD_FACTOR
  const ride =
    route && route.durationSeconds > 0
      ? { miles: route.distanceMiles, minutes: Math.ceil(route.durationSeconds / 60), byRoad: true }
      : { miles: Math.round(estimated * 10) / 10, minutes: Math.ceil((estimated / rules.averageSpeedMph) * 60), byRoad: false }
  const road = maps ? await roadToPickup(day.drivers, pickup, v.pickup) : undefined

  const plan = planPickup(
    {
      trip: {
        id: 0,
        label: "this trip",
        spaceType: v.spaceType,
        tripType: v.round ? "round" : "one",
        returnPickupMinutes: v.round ? toMinutes(v.returnTime) : null,
        pickupPoint: pickup,
        dropPoint: dropoff,
      },
      appointmentMinutes: appointment,
      rideMinutes: ride.minutes,
      arriveEarlyMinutes: rules.arriveEarlyMinutes,
    },
    day.drivers,
    { speedMph: rules.averageSpeedMph, serviceLevels: rules.serviceLevels, road, distanceUnit: metrics.distanceUnit }
  )

  return {
    ok: true,
    pickupTime: plan.idealMinutes == null ? null : fromMinutes(plan.idealMinutes),
    ride,
    arriveEarlyMinutes: rules.arriveEarlyMinutes,
    loadMinutes: loadMinutes(rules.serviceLevels, v.spaceType),
    garageSet: !!rules.garagePoint,
    options: plan.options.map((o) => ({
      driverId: o.driverId,
      name: o.name,
      pickupTime: fromMinutes(o.pickupMinutes),
      miles: o.deadheadMiles,
      minutes: o.deadheadMinutes,
      fromLabel: o.fromLabel,
      capabilityUnknown: o.capabilityUnknown,
    })),
    unavailable: plan.unavailable,
  }
}
