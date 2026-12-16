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
  /** What `start` is, for reasons: "the garage", "their current location". */
  startLabel?: string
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
  /**
   * Second pass for trips the strict pass left over (default on): faster driving, no buffer and a
   * few minutes' slack, proposed as "Tight" rows the dispatcher checks before assigning.
   */
  relaxedPass?: boolean
  /** Unit for distances in the reasons shown to the dispatcher (the org's metrics). Distances are computed in miles. */
  distanceUnit?: DistanceUnit
  /** Real road distances where the map service gave them, by roadKey(from, to); the rest are estimated. */
  road?: RoadTable
}

export type RoadTable = Map<string, { miles: number; minutes: number }>

export function roadKey(from: string, to: string): string {
  return `${from}>${to}`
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
  /** Found by the relaxed second pass: the timing is tight. */
  tight?: boolean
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

/** How the relaxed second pass loosens the rules. */
export const RELAXED_PASS = {
  /** Speed multiplier (25 mph becomes 35 mph). */
  speedFactor: 1.4,
  bufferMinutes: 0,
  /** Minutes a driver may arrive after the pickup time. */
  graceMinutes: 15,
}

/** A leg on a driver's day. */
type Block = {
  tripId: number
  label: string
  start: number
  /** Estimated drop-off. */
  dropAt: number
  from: LatLon
  to: LatLon
  /** The estimated drop-off before it was cut back to the broker's return pickup time. */
  estimatedDropAt?: number
}

type Rejection =
  | "capability"
  | "busy"
  | "unreachable"
  | "next"
  | "shift"
  | "off"

/** For counts: "3 already busy then, 1 would be late for their next trip". */
const REJECTION_LABEL: Record<Rejection, string> = {
  capability: "vehicle can't carry this space type",
  busy: "already busy then",
  unreachable: "can't reach the pickup in time",
  next: "would be late for their next trip",
  shift: "outside their shift",
  off: "off that day",
}

/** When every driver failed the same way. */
const ALL_REJECTED: Record<Exclude<Rejection, "capability">, string> = {
  busy: "every driver is already busy then",
  unreachable: "no driver can reach the pickup in time",
  next: "every driver would be late for their next trip",
  shift: "it's outside every driver's shift",
  off: "every driver is off that day",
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

/** Miles and minutes between two points: by road when known, otherwise estimated. */
function travelBetween(a: LatLon, b: LatLon, ctx: Ctx): { miles: number; minutes: number } | null {
  const known = a && b ? ctx.road?.get(roadKey(a, b)) : undefined
  if (known) return known
  const miles = roadMiles(a, b)
  return miles == null ? null : { miles, minutes: driveMinutes(miles, ctx.speedMph) }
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

type Ctx = Required<Omit<PlanOptions, "serviceLevels" | "relaxedPass" | "distanceUnit" | "road">> & {
  serviceLevels?: ServiceLevels
  road?: RoadTable
  /** Minutes a driver may arrive late (0 in the strict pass). */
  graceMinutes: number
}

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

/**
 * The timed legs of a trip as blocks (outbound unless already done, return when it has a time).
 * The broker's return pickup time wins over our estimate: when the estimated outbound would run
 * past it, the outbound is taken to end at the return pickup (the estimate, from straight-line
 * distance or the whole trip's miles, is the likelier error).
 */
function tripBlocks(t: PlanTrip, ctx: Ctx): Block[] {
  const label = t.label || `#${t.id}`
  const blocks: Block[] = []
  const round = t.tripType === "round"
  const add = (pickup: number, appointment: number | null | undefined, from: LatLon, to: LatLon) => {
    const dropAt = pickup + legMinutes(t, pickup, appointment, from, to, ctx)
    blocks.push({ tripId: t.id, label, start: pickup, dropAt, from, to })
  }
  if (t.pickupMinutes != null && !(round && t.apptCompleted)) add(t.pickupMinutes, t.appointmentMinutes, t.pickupPoint, t.dropPoint)
  if (round && t.returnPickupMinutes != null) add(t.returnPickupMinutes, t.returnAppointmentMinutes, t.dropPoint, t.pickupPoint)
  if (blocks.length === 2 && blocks[1].start > blocks[0].start && blocks[1].start < blocks[0].dropAt) {
    blocks[0] = { ...blocks[0], estimatedDropAt: blocks[0].dropAt, dropAt: blocks[1].start }
  }
  return blocks
}

/** When a driver is free after a block: the drop-off, plus the buffer unless the next leg is the same trip's. */
function freeAfter(b: Block, sameTrip: boolean, ctx: Ctx): number {
  return sameTrip ? b.dropAt : b.dropAt + ctx.bufferMinutes
}

type Fit = { ok: true; deadheadMiles: number | null; travelMinutes: number | null; firstOfDay: boolean; fromLabel: string } | { ok: false; why: Rejection; detail: string }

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
    const same = b.tripId === leg.tripId
    const bFree = freeAfter(b, same, ctx)
    const legFree = freeAfter(leg, same, ctx)
    if (leg.start < bFree && b.start < legFree) {
      return { ok: false, why: "busy", detail: `busy with trip ${b.label} ${clock(b.start)}–${clock(b.dropAt)}` }
    }
  }
  const prev = [...day].reverse().find((b) => b.start <= leg.start)
  const next = day.find((b) => b.start > leg.start)
  const from = prev ? prev.to : driver.start
  const way = travelBetween(from, leg.from, ctx)
  const travel = way?.minutes ?? 0
  const readyAt = prev ? freeAfter(prev, prev.tripId === leg.tripId, ctx) : driver.shifts?.find((s) => leg.start >= s.start)?.start
  if (readyAt != null && readyAt + travel > leg.start + ctx.graceMinutes) {
    const where = prev ? `drop-off of trip ${prev.label} (${clock(prev.dropAt)})` : `shift start (${clock(readyAt)})`
    return { ok: false, why: "unreachable", detail: `needs ${travel} min from the ${where}` }
  }
  if (next) {
    const nextTravel = travelBetween(leg.to, next.from, ctx)?.minutes ?? 0
    const free = freeAfter(leg, next.tripId === leg.tripId, ctx)
    if (free + nextTravel > next.start + ctx.graceMinutes) {
      return { ok: false, why: "next", detail: `would be late for trip ${next.label} at ${clock(next.start)}` }
    }
  }
  const fromLabel = prev ? `the drop-off of trip ${prev.label}` : (driver.startLabel ?? "their start location")
  return { ok: true, deadheadMiles: way?.miles ?? null, travelMinutes: way?.minutes ?? null, firstOfDay: !prev, fromLabel }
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

/** Whether a driver's vehicle can carry the space type: 'unknown' when it isn't recorded and that is allowed. */
function capabilityFor(driver: PlanDriver, need: Capability | null, ctx: Ctx): "yes" | "unknown" | "no" {
  if (!need) return "yes"
  if (driver.capabilities == null) return ctx.unknownCapability === "refuse" ? "no" : "unknown"
  return driver.capabilities.includes(need) ? "yes" : "no"
}

/** Whether all of a trip's legs fit a driver's day; the fit returned is the first leg's. */
function fitTrip(blocks: Block[], day: Block[], driver: PlanDriver, ctx: Ctx): Fit {
  let first: Fit | null = null
  for (const leg of blocks) {
    const fit = fitLeg(leg, day, driver, ctx)
    if (!fit.ok) return fit
    first ??= fit
    day = insert(day, [leg])
  }
  return first ?? { ok: false, why: "busy", detail: "no pickup time" }
}

type Attempt =
  | { ok: true; pick: Candidate }
  | { ok: false; rejections: Map<Rejection, number>; need: Capability | null }

/** The best driver for one trip on the days as they stand, or why there is none. */
function tryPlace(trip: PlanTrip, blocks: Block[], active: PlanDriver[], days: Map<number, Block[]>, counts: Map<number, number>, ctx: Ctx): Attempt {
  const need = requiredCapability(trip.spaceType)
  const candidates: Candidate[] = []
  const rejections = new Map<Rejection, number>()
  const reject = (why: Rejection) => rejections.set(why, (rejections.get(why) ?? 0) + 1)

  for (const driver of active) {
    const capability = capabilityFor(driver, need, ctx)
    if (capability === "no") {
      reject("capability")
      continue
    }
    const first = fitTrip(blocks, days.get(driver.id) ?? [], driver, ctx)
    if (!first.ok) {
      reject(first.why)
      continue
    }
    candidates.push({
      driver,
      deadheadMiles: first.deadheadMiles,
      fromLabel: first.fromLabel,
      tripCount: counts.get(driver.id) ?? 0,
      capabilityUnknown: capability === "unknown",
      blocks,
    })
  }

  const pick = choose(candidates, ctx.tieMiles)
  return pick ? { ok: true, pick } : { ok: false, rejections, need }
}

function contextFor(options: PlanOptions): Ctx {
  return {
    speedMph: options.speedMph && options.speedMph > 0 ? options.speedMph : AUTO_ASSIGN_DEFAULTS.speedMph,
    bufferMinutes: options.bufferMinutes ?? AUTO_ASSIGN_DEFAULTS.bufferMinutes,
    unknownLegMinutes: options.unknownLegMinutes ?? AUTO_ASSIGN_DEFAULTS.unknownLegMinutes,
    tieMiles: options.tieMiles ?? AUTO_ASSIGN_DEFAULTS.tieMiles,
    unknownCapability: options.unknownCapability ?? AUTO_ASSIGN_DEFAULTS.unknownCapability,
    serviceLevels: options.serviceLevels,
    road: options.road,
    graceMinutes: 0,
  }
}

/** A relaxed pass can help only when timing was the problem, not the vehicle or the shift. */
function timingOnly(rejections: Map<Rejection, number>): boolean {
  return [...rejections.keys()].some((why) => why === "busy" || why === "unreachable" || why === "next")
}

/**
 * Proposes a driver for each unassigned trip. Trips go in pickup-time order;
 * each proposal is added to its driver's day before the next trip is placed,
 * so two proposals never overlap. Among the drivers who can take a trip, the
 * closest (by deadhead from their previous drop-off or start location) wins;
 * drivers within `tieMiles` of the closest count as equally close and the one
 * with fewer trips that day wins, to spread the work.
 *
 * Trips the strict pass can't place for timing reasons get a second, relaxed
 * pass (RELAXED_PASS: faster driving, no buffer, a little slack); what it finds
 * is proposed as "Tight", for the dispatcher to check.
 */
export function planAutoAssign(trips: PlanTrip[], drivers: PlanDriver[], options: PlanOptions = {}): AutoAssignPlan {
  const ctx = contextFor(options)
  const relaxed: Ctx = {
    ...ctx,
    speedMph: ctx.speedMph * RELAXED_PASS.speedFactor,
    bufferMinutes: Math.min(ctx.bufferMinutes, RELAXED_PASS.bufferMinutes),
    graceMinutes: RELAXED_PASS.graceMinutes,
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

  const accept = (trip: PlanTrip, blocks: Block[], pick: Candidate, tight: boolean) => {
    days.set(pick.driver.id, insert(days.get(pick.driver.id) ?? [], blocks))
    counts.set(pick.driver.id, pick.tripCount + 1)
    const need = requiredCapability(trip.spaceType)
    const parts: string[] = []
    if (tight) parts.push("Tight timing: fits only with faster driving and no buffer, check before assigning")
    parts.push(
      pick.deadheadMiles == null
        ? `Free at ${clock(blocks[0].start)}; distance unknown (missing location)`
        : `${fmtMiles(pick.deadheadMiles, distanceUnit)} from ${pick.fromLabel}`
    )
    parts.push(`${pick.tripCount} other trip${pick.tripCount === 1 ? "" : "s"} that day`)
    if (trip.tripType === "round") {
      parts.push(blocks.length === 2 ? `return at ${clock(blocks[1].start)} included` : "return is will call")
      if (blocks[0].estimatedDropAt != null) {
        parts.push(`outbound estimated to ${clock(blocks[0].estimatedDropAt)}, planned to the booked return time instead`)
      }
    }
    if (pick.capabilityUnknown) parts.push(`vehicle's ${need === "wch" ? "wheelchair" : "stretcher"} capability isn't recorded, check it`)
    assignments.push({
      tripId: trip.id,
      driverId: pick.driver.id,
      driverName: pick.driver.name,
      reason: parts.join(" · "),
      deadheadMiles: pick.deadheadMiles == null ? null : Math.round(pick.deadheadMiles * 10) / 10,
      needsReview: pick.capabilityUnknown || tight,
      ...(tight ? { tight: true } : {}),
    })
  }

  const leftovers: { trip: PlanTrip; reason: string; retry: boolean }[] = []
  for (const { trip, blocks } of withBlocks) {
    if (!blocks.length) {
      leftovers.push({ trip, reason: "Will call: no pickup time yet, so it can't be planned.", retry: false })
      continue
    }
    if (blocks.length === 2 && blocks[1].start <= blocks[0].start) {
      leftovers.push({
        trip,
        reason: `The return pickup (${clock(blocks[1].start)}) is not after the outbound pickup (${clock(blocks[0].start)}): check the times.`,
        retry: false,
      })
      continue
    }
    if (!active.length) {
      leftovers.push({ trip, reason: "No active drivers.", retry: false })
      continue
    }
    const attempt = tryPlace(trip, blocks, active, days, counts, ctx)
    if (attempt.ok) accept(trip, blocks, attempt.pick, false)
    else leftovers.push({ trip, reason: whyNot(attempt.rejections, attempt.need), retry: timingOnly(attempt.rejections) })
  }

  // Second pass, still in pickup order, on the days as the first pass left them.
  for (const left of leftovers) {
    if (left.retry && options.relaxedPass !== false) {
      const blocks = tripBlocks(left.trip, relaxed)
      const attempt = tryPlace(left.trip, blocks, active, days, counts, relaxed)
      if (attempt.ok) {
        accept(left.trip, blocks, attempt.pick, true)
        continue
      }
    }
    unassignable.push({ tripId: left.trip.id, reason: left.reason })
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
    return `No driver fits: ${ALL_REJECTED[why]}.`
  }
  const total = entries.reduce((s, [, n]) => s + n, 0)
  const detail = entries
    .sort((a, b) => b[1] - a[1])
    .map(([why, n]) => `${n} ${REJECTION_LABEL[why]}`)
    .join(", ")
  return `No driver fits (${total} checked): ${detail}.`
}

export type PickupRequest = {
  /** The trip being booked; its pickup time is what gets worked out. */
  trip: Omit<PlanTrip, "pickupMinutes" | "appointmentMinutes" | "durationMinutes">
  appointmentMinutes: number
  /** Minutes driving from the pickup to the appointment. */
  rideMinutes: number
  /** How long before the appointment the passenger should arrive. */
  arriveEarlyMinutes: number
}

export type PickupOption = {
  driverId: number
  name: string
  /** Minutes after midnight. */
  pickupMinutes: number
  /** Empty miles and minutes to the pickup; null when where the driver will be is unknown. */
  deadheadMiles: number | null
  deadheadMinutes: number | null
  /** Where they come from: "the garage", "the drop-off of trip 1042". */
  fromLabel: string
  tripCount: number
  capabilityUnknown: boolean
}

export type PickupPlan = {
  /** The pickup that gets the passenger there `arriveEarlyMinutes` early; null when it would fall before midnight. */
  idealMinutes: number | null
  /** Every driver who gets the passenger there on time, fewest empty miles first. */
  options: PickupOption[]
  unavailable: { driverId: number; reason: string }[]
}

/**
 * The pickup time for a trip with an appointment, from where each driver will be: the garage (or
 * other start) before their first trip, otherwise the drop-off before this one. Each driver is
 * tried at the ideal pickup, then at later ones down to arriving exactly on time, so a driver who
 * finishes nearby a few minutes later still gets the trip, with the pickup moved to when they can
 * be there. The closest driver comes first.
 */
export function planPickup(req: PickupRequest, drivers: PlanDriver[], options: PlanOptions = {}): PickupPlan {
  const ctx = contextFor(options)
  const need = requiredCapability(req.trip.spaceType)
  const legTime = Math.max(Math.ceil(req.rideMinutes) + loadMinutes(ctx.serviceLevels, req.trip.spaceType), 5)
  const latest = req.appointmentMinutes - legTime
  if (latest < 0) return { idealMinutes: null, options: [], unavailable: [] }
  const ideal = Math.max(latest - Math.max(req.arriveEarlyMinutes, 0), 0)

  const found: PickupOption[] = []
  const unavailable: PickupPlan["unavailable"] = []
  for (const driver of drivers) {
    if (!driver.active) continue
    const capability = capabilityFor(driver, need, ctx)
    if (capability === "no") {
      unavailable.push({ driverId: driver.id, reason: `their vehicle isn't recorded as ${need === "str" ? "stretcher" : "wheelchair"}-capable` })
      continue
    }
    const day = insert([], driver.trips.flatMap((t) => tripBlocks(t, ctx)))
    let reason = ""
    let option: PickupOption | null = null
    for (let at = ideal; at <= latest && !option; at++) {
      const blocks = tripBlocks({ ...req.trip, pickupMinutes: at, appointmentMinutes: req.appointmentMinutes, durationMinutes: legTime }, ctx)
      const fit = fitTrip(blocks, day, driver, ctx)
      if (!fit.ok) {
        reason = fit.detail
      } else if (fit.firstOfDay && fit.travelMinutes != null && fit.travelMinutes > at) {
        reason = `${formatDistance(fit.deadheadMiles ?? 0, options.distanceUnit ?? "mile", 0)} away`
      } else {
        option = {
          driverId: driver.id,
          name: driver.name,
          pickupMinutes: at,
          deadheadMiles: fit.deadheadMiles == null ? null : Math.round(fit.deadheadMiles * 10) / 10,
          deadheadMinutes: fit.travelMinutes,
          fromLabel: fit.fromLabel,
          tripCount: driver.trips.length,
          capabilityUnknown: capability === "unknown",
        }
      }
    }
    if (option) found.push(option)
    else unavailable.push({ driverId: driver.id, reason })
  }
  found.sort(
    (a, b) =>
      Number(a.capabilityUnknown) - Number(b.capabilityUnknown) ||
      (a.deadheadMiles ?? Infinity) - (b.deadheadMiles ?? Infinity) ||
      a.tripCount - b.tripCount ||
      a.driverId - b.driverId
  )
  return { idealMinutes: ideal, options: found, unavailable }
}
