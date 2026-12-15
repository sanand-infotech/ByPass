// Auto-assign: proposes a driver for each of a day's unassigned trips.
// Pure (relative .ts imports only) so the unit tests load it directly; the
// server actions in lib/actions/auto-assign.ts feed it and apply its plan.
//
// Model (follows lib/trips/legs.ts): a trip row has one driver. A round trip
// is two legs on that driver, outbound (pickup → drop-off) then return
// (drop-off → pickup) at the return pickup time, so both legs must fit the
// same driver's day. Each leg occupies its driver from its pickup time until
// its estimated drop-off plus a buffer.

import { formatDistance, type DistanceUnit } from "../metrics/units.ts"
import { loadMinutes, ROAD_FACTOR, straightMiles, type ServiceLevels } from "./rules.ts"

/** "lat,lon" as stored on trips and drivers; null or "0,0" when unknown. */
export type LatLon = string | null

/** Special equipment a vehicle can carry. Ambulatory (and broker) trips fit any vehicle. */
export type Capability = "wch" | "str"

export type PlanTrip = {
  id: number
  /** Trip number, for reasons that mention another trip. */
  label?: string | null
  /** amb | wch | str | brk; null reads as ambulatory. */
  spaceType: string | null
  tripType: string | null
  /** Round trip whose outbound is already done: only the return leg is left. */
  apptCompleted?: boolean
  /** Minutes after midnight; null = will call (no time yet). */
  pickupMinutes: number | null
  appointmentMinutes?: number | null
  /** Return leg of a round trip on the same day; null = will call or another day. */
  returnPickupMinutes?: number | null
  returnAppointmentMinutes?: number | null
  pickupPoint: LatLon
  dropPoint: LatLon
  /** Road miles of one leg when known (e.g. the broker's mileage); otherwise estimated from the points. */
  legMiles?: number | null
  /** Overrides the estimated minutes of one leg (pickup to drop-off, including load/unload). */
  durationMinutes?: number | null
}

/** A span the driver works, in minutes after midnight (end may pass 1440 for an overnight shift). */
export type ShiftWindow = { start: number; end: number }

export type PlanDriver = {
  id: number
  name: string
  active: boolean
  /** What the driver's vehicle(s) can carry; null when not recorded. */
  capabilities: Capability[] | null
  /** Where the driver starts the day, when known. */
  start: LatLon
  /**
   * The driver's shift windows that day. Undefined/null: no shift pattern
   * recorded, so any time is allowed. An empty array: off that day.
   */
  shifts?: ShiftWindow[] | null
  /** Trips already assigned to this driver that day (not cancelled). */
  trips: PlanTrip[]
}

export type PlanOptions = {
  /** Average city driving speed. */
  speedMph?: number
  /** Minutes added after each estimated drop-off before the driver is free. */
  bufferMinutes?: number
  /** Load/unload minutes per space type (dispatch settings). */
  serviceLevels?: ServiceLevels
  /** Minutes a leg is assumed to take when neither distance nor appointment time is known. */
  unknownLegMinutes?: number
  /** Deadheads within this many miles of the best one count as equally close, so load balance decides. */
  tieMiles?: number
  /** Drivers whose vehicle capability is not recorded: 'allow' proposes them for wch/str trips flagged for review. */
  unknownCapability?: "allow" | "refuse"
  /** Unit for distances in the reasons shown to the dispatcher (the org's metrics). Distances are computed in miles. */
  distanceUnit?: DistanceUnit
}

export type ProposedAssignment = {
  tripId: number
  driverId: number
  driverName: string
  reason: string
  /** Empty-vehicle miles to the first pickup (road estimate), null when a location is unknown. */
  deadheadMiles: number | null
  /** The dispatcher should check something before confirming (e.g. vehicle capability not recorded). */
  needsReview: boolean
}

export type UnassignableTrip = { tripId: number; reason: string }

export type AutoAssignPlan = { assignments: ProposedAssignment[]; unassignable: UnassignableTrip[] }

export const AUTO_ASSIGN_DEFAULTS = {
  speedMph: 25,
  bufferMinutes: 10,
  unknownLegMinutes: 45,
  tieMiles: 1,
  unknownCapability: "allow" as const,
}

/** A leg on a driver's day. */
type Block = {
  tripId: number
  label: string
  start: number
  /** Estimated drop-off. */
  dropAt: number
  /** Drop-off plus the buffer: when the driver is free again. */
  freeAt: number
  from: LatLon
  to: LatLon
}

type Rejection =
  | "capability"
  | "busy"
  | "unreachable"
  | "next"
  | "shift"
  | "off"

const REJECTION_LABEL: Record<Rejection, string> = {
  capability: "vehicle can't carry this space type",
  busy: "already busy then",
  unreachable: "can't reach the pickup in time",
  next: "would be late for their next trip",
  shift: "outside their shift",
  off: "off that day",
}

/** "9:05 AM" from minutes after midnight. */
export function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  const mm = String(m % 60).padStart(2, "0")
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? "AM" : "PM"}`
}

function roadMiles(a: LatLon, b: LatLon): number | null {
  const m = straightMiles(a, b)
  return m == null ? null : m * ROAD_FACTOR
}

function driveMinutes(miles: number, speedMph: number): number {
  return Math.ceil((miles / speedMph) * 60)
}

/** The space type a trip needs, as a capability (null = any vehicle). */
export function requiredCapability(spaceType: string | null): Capability | null {
  return spaceType === "wch" || spaceType === "str" ? spaceType : null
}

/**
 * What a vehicle can carry, read from the free-text fields the vehicles form
 * has (there is no dedicated capability column): a "wch"/"wheelchair"/"WAV"/
 * "ramp"/"lift" mention means wheelchair, "str"/"stretcher"/"gurney" means
 * stretcher. With no such mention, a sedan or SUV (MAS type SDN/SUV, or
 * "sedan"/"amb" in the text) is known to be ambulatory only; anything else is
 * unknown (null).
 */
export function vehicleCapabilities(v: {
  name?: string | null
  capacity_type?: string | null
  mas_vehicle_type?: string | null
  vehicle_group?: string | null
  others?: string | null
  comment?: string | null
}): Capability[] | null {
  const text = [v.name, v.capacity_type, v.mas_vehicle_type, v.vehicle_group, v.others, v.comment]
    .filter((s): s is string => typeof s === "string" && !!s.trim())
    .join(" ")
  const caps: Capability[] = []
  if (/\b(wch|wc|wheel\s*chair|wheelchair|wav|ramp|lift)\b/i.test(text)) caps.push("wch")
  if (/\b(str|stretcher|gurney)\b/i.test(text)) caps.push("str")
  if (caps.length) return caps
  if (/^(sdn|suv)$/i.test((v.mas_vehicle_type ?? "").trim()) || /\b(sedan|amb|ambulatory)\b/i.test(text)) return []
  return null
}

/** Capabilities of a driver from all their vehicles: known when any vehicle is known. */
export function driverCapabilities(vehicles: (Capability[] | null)[]): Capability[] | null {
  const known = vehicles.filter((c): c is Capability[] => c != null)
  if (!known.length) return null
  return [...new Set(known.flat())]
}

type Ctx = Required<Omit<PlanOptions, "serviceLevels" | "distanceUnit">> & { serviceLevels?: ServiceLevels }

/** Minutes one leg takes from pickup to drop-off. */
function legMinutes(t: PlanTrip, pickup: number, appointment: number | null | undefined, from: LatLon, to: LatLon, ctx: Ctx): number {
  if (t.durationMinutes != null && t.durationMinutes > 0) return Math.round(t.durationMinutes)
  const load = loadMinutes(ctx.serviceLevels, t.spaceType)
  const miles = t.legMiles != null && t.legMiles > 0 ? t.legMiles : roadMiles(from, to)
  if (miles != null) return Math.max(driveMinutes(miles, ctx.speedMph) + load, 5)
  // Imported trips repeat the pickup time as the appointment when there is none, so only a later one counts.
  if (appointment != null && appointment > pickup) return appointment - pickup
  return ctx.unknownLegMinutes + load
}

/** The timed legs of a trip as blocks (outbound unless already done, return when it has a time). */
function tripBlocks(t: PlanTrip, ctx: Ctx): Block[] {
  const label = t.label || `#${t.id}`
  const blocks: Block[] = []
  const round = t.tripType === "round"
  const add = (pickup: number, appointment: number | null | undefined, from: LatLon, to: LatLon) => {
    const dropAt = pickup + legMinutes(t, pickup, appointment, from, to, ctx)
    blocks.push({ tripId: t.id, label, start: pickup, dropAt, freeAt: dropAt + ctx.bufferMinutes, from, to })
  }
  if (t.pickupMinutes != null && !(round && t.apptCompleted)) add(t.pickupMinutes, t.appointmentMinutes, t.pickupPoint, t.dropPoint)
  if (round && t.returnPickupMinutes != null) add(t.returnPickupMinutes, t.returnAppointmentMinutes, t.dropPoint, t.pickupPoint)
  return blocks
}

type Fit = { ok: true; deadheadMiles: number | null; fromLabel: string } | { ok: false; why: Rejection; detail: string }

/** Whether one leg fits a driver's (sorted) day. */
function fitLeg(leg: Block, day: Block[], driver: PlanDriver, ctx: Ctx): Fit {
  if (driver.shifts) {
    if (driver.shifts.length === 0) return { ok: false, why: "off", detail: "off that day" }
    if (!driver.shifts.some((s) => leg.start >= s.start && leg.dropAt <= s.end)) {
      const s = driver.shifts[0]
      return { ok: false, why: "shift", detail: `shift is ${clock(s.start)}–${clock(s.end)}` }
    }
  }
  for (const b of day) {
    // A trip's own legs only need to not overlap in time; the buffer is for moving between trips.
    const bFree = b.tripId === leg.tripId ? b.dropAt : b.freeAt
    const legFree = b.tripId === leg.tripId ? leg.dropAt : leg.freeAt
    if (leg.start < bFree && b.start < legFree) {
      return { ok: false, why: "busy", detail: `busy with trip ${b.label} ${clock(b.start)}–${clock(b.dropAt)}` }
    }
  }
  const prev = [...day].reverse().find((b) => b.start <= leg.start)
  const next = day.find((b) => b.start > leg.start)
  const from = prev ? prev.to : driver.start
  const deadhead = roadMiles(from, leg.from)
  const travel = deadhead == null ? 0 : driveMinutes(deadhead, ctx.speedMph)
  const readyAt = prev ? (prev.tripId === leg.tripId ? prev.dropAt : prev.freeAt) : driver.shifts?.find((s) => leg.start >= s.start)?.start
  if (readyAt != null && readyAt + travel > leg.start) {
    const where = prev ? `drop-off of trip ${prev.label} (${clock(prev.dropAt)})` : `shift start (${clock(readyAt)})`
    return { ok: false, why: "unreachable", detail: `needs ${travel} min from the ${where}` }
  }
  if (next) {
    const onward = roadMiles(leg.to, next.from)
    const nextTravel = onward == null ? 0 : driveMinutes(onward, ctx.speedMph)
    const free = next.tripId === leg.tripId ? leg.dropAt : leg.freeAt
    if (free + nextTravel > next.start) {
      return { ok: false, why: "next", detail: `would be late for trip ${next.label} at ${clock(next.start)}` }
    }
  }
  const fromLabel = prev ? `the drop-off of trip ${prev.label}` : "their start location"
  return { ok: true, deadheadMiles: deadhead, fromLabel }
}

function insert(day: Block[], blocks: Block[]): Block[] {
  return [...day, ...blocks].sort((a, b) => a.start - b.start)
}

type Candidate = {
  driver: PlanDriver
  deadheadMiles: number | null
  fromLabel: string
  tripCount: number
  capabilityUnknown: boolean
  blocks: Block[]
}

function fmtMiles(m: number, unit: DistanceUnit): string {
  return formatDistance(m, unit)
}

/**
 * Proposes a driver for each unassigned trip. Trips go in pickup-time order;
 * each proposal is added to its driver's day before the next trip is placed,
 * so two proposals never overlap. Among the drivers who can take a trip, the
 * closest (by deadhead from their previous drop-off or start location) wins;
 * drivers within `tieMiles` of the closest count as equally close and the one
 * with fewer trips that day wins, to spread the work.
 */
export function planAutoAssign(trips: PlanTrip[], drivers: PlanDriver[], options: PlanOptions = {}): AutoAssignPlan {
  const ctx: Ctx = {
    speedMph: options.speedMph && options.speedMph > 0 ? options.speedMph : AUTO_ASSIGN_DEFAULTS.speedMph,
    bufferMinutes: options.bufferMinutes ?? AUTO_ASSIGN_DEFAULTS.bufferMinutes,
    unknownLegMinutes: options.unknownLegMinutes ?? AUTO_ASSIGN_DEFAULTS.unknownLegMinutes,
    tieMiles: options.tieMiles ?? AUTO_ASSIGN_DEFAULTS.tieMiles,
    unknownCapability: options.unknownCapability ?? AUTO_ASSIGN_DEFAULTS.unknownCapability,
    serviceLevels: options.serviceLevels,
  }

  const distanceUnit: DistanceUnit = options.distanceUnit ?? "mile"
  const active = drivers.filter((d) => d.active)
  const days = new Map<number, Block[]>()
  const counts = new Map<number, number>()
  for (const d of active) {
    days.set(d.id, insert([], d.trips.flatMap((t) => tripBlocks(t, ctx))))
    counts.set(d.id, d.trips.length)
  }

  const assignments: ProposedAssignment[] = []
  const unassignable: UnassignableTrip[] = []

  const withBlocks = trips.map((t) => ({ trip: t, blocks: tripBlocks(t, ctx) }))
  const firstStart = (x: { blocks: Block[] }) => (x.blocks.length ? x.blocks[0].start : Infinity)
  withBlocks.sort((a, b) => firstStart(a) - firstStart(b) || a.trip.id - b.trip.id)

  for (const { trip, blocks } of withBlocks) {
    if (!blocks.length) {
      unassignable.push({ tripId: trip.id, reason: "Will call: no pickup time yet, so it can't be planned." })
      continue
    }
    if (blocks.length === 2 && blocks[1].start < blocks[0].dropAt) {
      unassignable.push({
        tripId: trip.id,
        reason: `The return pickup (${clock(blocks[1].start)}) is before the outbound leg can finish (about ${clock(blocks[0].dropAt)}).`,
      })
      continue
    }
    if (!active.length) {
      unassignable.push({ tripId: trip.id, reason: "No active drivers." })
      continue
    }

    const need = requiredCapability(trip.spaceType)
    const candidates: Candidate[] = []
    const rejections = new Map<Rejection, number>()
    const reject = (why: Rejection) => rejections.set(why, (rejections.get(why) ?? 0) + 1)

    for (const driver of active) {
      let capabilityUnknown = false
      if (need) {
        if (driver.capabilities == null) {
          if (ctx.unknownCapability === "refuse") {
            reject("capability")
            continue
          }
          capabilityUnknown = true
        } else if (!driver.capabilities.includes(need)) {
          reject("capability")
          continue
        }
      }
      let day = days.get(driver.id) ?? []
      let first: Fit | null = null
      let failed: Rejection | null = null
      for (const leg of blocks) {
        const fit = fitLeg(leg, day, driver, ctx)
        if (!fit.ok) {
          failed = fit.why
          break
        }
        first ??= fit
        day = insert(day, [leg])
      }
      if (failed || !first || !first.ok) {
        reject(failed ?? "busy")
        continue
      }
      candidates.push({
        driver,
        deadheadMiles: first.deadheadMiles,
        fromLabel: first.fromLabel,
        tripCount: counts.get(driver.id) ?? 0,
        capabilityUnknown,
        blocks,
      })
    }

    const pick = choose(candidates, ctx.tieMiles)
    if (!pick) {
      unassignable.push({ tripId: trip.id, reason: whyNot(rejections, need) })
      continue
    }

    days.set(pick.driver.id, insert(days.get(pick.driver.id) ?? [], blocks))
    counts.set(pick.driver.id, pick.tripCount + 1)

    const parts: string[] = []
    parts.push(
      pick.deadheadMiles == null
        ? `Free at ${clock(blocks[0].start)}; distance unknown (missing location)`
        : `${fmtMiles(pick.deadheadMiles, distanceUnit)} from ${pick.fromLabel}`
    )
    parts.push(`${pick.tripCount} other trip${pick.tripCount === 1 ? "" : "s"} that day`)
    if (trip.tripType === "round") {
      parts.push(blocks.length === 2 ? `return at ${clock(blocks[1].start)} included` : "return is will call")
    }
    if (pick.capabilityUnknown) parts.push(`vehicle's ${need === "wch" ? "wheelchair" : "stretcher"} capability isn't recorded, check it`)
    assignments.push({
      tripId: trip.id,
      driverId: pick.driver.id,
      driverName: pick.driver.name,
      reason: parts.join(" · "),
      deadheadMiles: pick.deadheadMiles == null ? null : Math.round(pick.deadheadMiles * 10) / 10,
      needsReview: pick.capabilityUnknown,
    })
  }

  return { assignments, unassignable }
}

/**
 * Known capability before unknown; then the closest (unknown distance last),
 * treating anyone within `tieMiles` of the closest as equally close, where
 * fewer trips that day wins; then the shorter deadhead, then the lower id.
 */
function choose(candidates: Candidate[], tieMiles: number): Candidate | null {
  if (!candidates.length) return null
  const known = candidates.filter((c) => !c.capabilityUnknown)
  const pool = known.length ? known : candidates
  const located = pool.filter((c) => c.deadheadMiles != null)
  let near: Candidate[]
  if (located.length) {
    const best = Math.min(...located.map((c) => c.deadheadMiles as number))
    near = located.filter((c) => (c.deadheadMiles as number) <= best + tieMiles)
  } else {
    near = pool
  }
  return [...near].sort(
    (a, b) =>
      a.tripCount - b.tripCount ||
      (a.deadheadMiles ?? Infinity) - (b.deadheadMiles ?? Infinity) ||
      a.driver.id - b.driver.id
  )[0]
}

function whyNot(rejections: Map<Rejection, number>, need: Capability | null): string {
  const entries = [...rejections.entries()]
  if (entries.length === 1) {
    const [why] = entries[0]
    if (why === "capability") return `No driver's vehicle is recorded as ${need === "str" ? "stretcher" : "wheelchair"}-capable.`
    return `No driver fits: every driver is ${REJECTION_LABEL[why]}.`
  }
  const total = entries.reduce((s, [, n]) => s + n, 0)
  const detail = entries
    .sort((a, b) => b[1] - a[1])
    .map(([why, n]) => `${n} ${REJECTION_LABEL[why]}`)
    .join(", ")
  return `No driver fits (${total} checked): ${detail}.`
}
