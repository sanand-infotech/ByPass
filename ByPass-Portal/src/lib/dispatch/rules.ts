// Scheduling rules, rate precedence and trip change diffs. Pure (relative .ts
// imports only) so the unit tests load them directly.

import { toAmount, type Rates } from "../billing/bill.ts"

export type ServiceLevelKey = "amb" | "wch" | "str" | "brk"
/** Minutes to load the passenger at pickup and unload at drop-off, per level of service (space type). */
export type ServiceLevels = Record<ServiceLevelKey, { load: number; unload: number }>

export const SERVICE_LEVEL_LABEL: Record<ServiceLevelKey, string> = {
  amb: "Ambulatory",
  wch: "Wheelchair",
  str: "Stretcher",
  brk: "Broker",
}

export const DEFAULT_SERVICE_LEVELS: ServiceLevels = {
  amb: { load: 0, unload: 0 },
  wch: { load: 5, unload: 5 },
  str: { load: 10, unload: 10 },
  brk: { load: 0, unload: 0 },
}

export function parseServiceLevels(raw: unknown): ServiceLevels {
  const out: ServiceLevels = JSON.parse(JSON.stringify(DEFAULT_SERVICE_LEVELS))
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out
  for (const k of Object.keys(out) as ServiceLevelKey[]) {
    const v = (raw as Record<string, unknown>)[k]
    if (!v || typeof v !== "object") continue
    const load = Number((v as Record<string, unknown>).load)
    const unload = Number((v as Record<string, unknown>).unload)
    if (Number.isFinite(load) && load >= 0) out[k].load = Math.round(load)
    if (Number.isFinite(unload) && unload >= 0) out[k].unload = Math.round(unload)
  }
  return out
}

export type DispatchRules = {
  lateAfterMinutes: number
  /** 'driver': road time to the appointment, checked against where the closest driver will be. */
  pickupCalc: "fixed" | "distance" | "driver"
  pickupLeadMinutes: number
  /** How long before the appointment the passenger should arrive ('driver' mode). */
  arriveEarlyMinutes: number
  /** Where the org's drivers start the day; the point is "lat,lon". Null: not set. */
  garageAddress: string | null
  garagePoint: string | null
  averageSpeedMph: number
  returnAfterMinutes: number
  willCallOffsetMinutes: number
  autoCancelReturnOnNoShow: boolean
  defaultBaseRate: number
  defaultPerMileRate: number
  serviceLevels: ServiceLevels
  billingNpi: string | null
  billingTaxId: string | null
  billingAddress: BillingAddress | null
}

/** Billing provider address and phone, printed on claim files. */
export type BillingAddress = { street: string; city: string; state: string; zipcode: string; phone: string }

export function parseBillingAddress(v: unknown): BillingAddress | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "")
  const out = { street: s("street"), city: s("city"), state: s("state"), zipcode: s("zipcode"), phone: s("phone") }
  return Object.values(out).some(Boolean) ? out : null
}

/** What an org gets before anyone saves its dispatch settings (matches the column defaults). */
export const DEFAULT_RULES: DispatchRules = {
  lateAfterMinutes: 15,
  pickupCalc: "fixed",
  pickupLeadMinutes: 30,
  arriveEarlyMinutes: 10,
  garageAddress: null,
  garagePoint: null,
  averageSpeedMph: 25,
  returnAfterMinutes: 60,
  willCallOffsetMinutes: 15,
  autoCancelReturnOnNoShow: true,
  defaultBaseRate: 0,
  defaultPerMileRate: 0,
  serviceLevels: DEFAULT_SERVICE_LEVELS,
  billingNpi: null,
  billingTaxId: null,
  billingAddress: null,
}

/** dispatch_settings row (snake_case, numerics may arrive as strings) → rules. */
export function rulesFromRow(row: Record<string, unknown> | null | undefined): DispatchRules {
  if (!row) return { ...DEFAULT_RULES }
  const n = (v: unknown, d: number) => {
    const x = typeof v === "number" ? v : Number(v)
    return Number.isFinite(x) ? x : d
  }
  return {
    lateAfterMinutes: n(row.late_after_minutes, DEFAULT_RULES.lateAfterMinutes),
    pickupCalc: row.pickup_calc === "distance" || row.pickup_calc === "driver" ? row.pickup_calc : "fixed",
    pickupLeadMinutes: n(row.pickup_lead_minutes, DEFAULT_RULES.pickupLeadMinutes),
    arriveEarlyMinutes: row.arrive_early_minutes == null ? DEFAULT_RULES.arriveEarlyMinutes : n(row.arrive_early_minutes, DEFAULT_RULES.arriveEarlyMinutes),
    garageAddress: typeof row.garage_address === "string" && row.garage_address.trim() ? row.garage_address.trim() : null,
    garagePoint: typeof row.garage_latlong === "string" && row.garage_latlong.trim() ? row.garage_latlong.trim() : null,
    averageSpeedMph: n(row.average_speed_mph, DEFAULT_RULES.averageSpeedMph) || DEFAULT_RULES.averageSpeedMph,
    returnAfterMinutes: n(row.return_after_minutes, DEFAULT_RULES.returnAfterMinutes),
    willCallOffsetMinutes: n(row.will_call_offset_minutes, DEFAULT_RULES.willCallOffsetMinutes),
    autoCancelReturnOnNoShow: row.auto_cancel_return_on_no_show !== false,
    defaultBaseRate: n(row.default_base_rate, 0),
    defaultPerMileRate: n(row.default_per_mile_rate, 0),
    serviceLevels: parseServiceLevels(row.service_levels),
    billingNpi: typeof row.billing_npi === "string" && row.billing_npi.trim() ? row.billing_npi.trim() : null,
    billingTaxId: typeof row.billing_tax_id === "string" && row.billing_tax_id.trim() ? row.billing_tax_id.trim() : null,
    billingAddress: parseBillingAddress(row.billing_address),
  }
}

/** "HH:MM[:SS]" → minutes after midnight, or null. */
export function toMinutes(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time ?? "")
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

/** Minutes after midnight → "HH:MM", clamped to the same day (00:00–23:59). */
export function fromMinutes(total: number): string {
  const t = Math.min(Math.max(Math.round(total), 0), 23 * 60 + 59)
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`
}

/** Straight-line miles between two "lat,lon" points (or null when either is missing). */
export function straightMiles(a: string | null | undefined, b: string | null | undefined): number | null {
  const p = (s: string | null | undefined) => {
    const [la, lo] = (s ?? "").split(",").map(Number)
    return Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0) ? { la, lo } : null
  }
  const x = p(a)
  const y = p(b)
  if (!x || !y) return null
  const r = (d: number) => (d * Math.PI) / 180
  const dLa = r(y.la - x.la)
  const dLo = r(y.lo - x.lo)
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(x.la)) * Math.cos(r(y.la)) * Math.sin(dLo / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(h))
}

/** Roads are longer than the straight line; 1.3 is a common urban detour factor. */
export const ROAD_FACTOR = 1.3

/**
 * The pickup time to suggest for an appointment. 'fixed' leaves the lead time
 * before the appointment; 'distance' adds the drive at the average speed when
 * the trip distance is known (otherwise it falls back to the lead time alone).
 * 'driver' shows this estimate (early arrival + drive) until planPickup has
 * checked the drivers; without a distance it uses the lead time.
 */
export function suggestPickupTime(
  appointmentTime: string,
  rules: Pick<DispatchRules, "pickupCalc" | "pickupLeadMinutes" | "averageSpeedMph"> & { serviceLevels?: ServiceLevels; arriveEarlyMinutes?: number },
  miles?: number | null,
  spaceType?: string | null
): string | null {
  const appt = toMinutes(appointmentTime)
  if (appt == null) return null
  const known = miles != null && miles > 0
  const early = rules.pickupCalc === "driver" && known ? (rules.arriveEarlyMinutes ?? DEFAULT_RULES.arriveEarlyMinutes) : rules.pickupLeadMinutes
  let lead = early + loadMinutes(rules.serviceLevels, spaceType)
  if (rules.pickupCalc !== "fixed" && known) {
    lead += Math.ceil(((miles * ROAD_FACTOR) / rules.averageSpeedMph) * 60)
  }
  return fromMinutes(appt - lead)
}

/** Load + unload minutes for a level of service (0 when unknown). */
export function loadMinutes(levels: ServiceLevels | undefined, spaceType: string | null | undefined): number {
  const l = levels && spaceType && spaceType in levels ? levels[spaceType as ServiceLevelKey] : null
  return l ? l.load + l.unload : 0
}

/** Return pickup suggested after the appointment. */
export function suggestReturnTime(appointmentTime: string, rules: DispatchRules): string | null {
  const appt = toMinutes(appointmentTime)
  return appt == null ? null : fromMinutes(appt + rules.returnAfterMinutes)
}

/** "Activate will call": the pickup time to set, as "HH:MM:00", from the current wall-clock minutes. */
export function willCallPickup(nowMinutes: number, rules: DispatchRules): string {
  return `${fromMinutes(nowMinutes + rules.willCallOffsetMinutes)}:00`
}

export type SourceRates = { base_rate?: unknown; per_mile_rate?: unknown } | null | undefined

/**
 * The default rates for a trip with no rates of its own: its funding source's
 * rate card when it has one, else the org's.
 */
export function defaultRatesFor(source: SourceRates, rules: Pick<DispatchRules, "defaultBaseRate" | "defaultPerMileRate">): Rates {
  const base = source?.base_rate == null || source.base_rate === "" ? null : toAmount(source.base_rate)
  const perMile = source?.per_mile_rate == null || source.per_mile_rate === "" ? null : toAmount(source.per_mile_rate)
  if (base != null || perMile != null) return { fixed: base ?? 0, perMile: perMile ?? 0 }
  return { fixed: rules.defaultBaseRate, perMile: rules.defaultPerMileRate }
}

/** Fields shown in the trip history, with plain-language labels. */
export const TRIP_FIELD_LABEL: Record<string, string> = {
  passenger_id: "Passenger",
  driver_id: "Driver",
  funding_source: "Funding source",
  trip_date: "Date",
  trip_time_only: "Pickup time",
  appointment_date: "Appointment date",
  appointment_time_only: "Appointment time",
  return_trip_date: "Return date",
  return_trip_time_only: "Return pickup time",
  return_appointment_time_only: "Return appointment time",
  trip_type: "Trip type",
  trip_way: "Trip way",
  space_type: "Space type",
  wheel_chair: "Wheelchair",
  pick_up_address: "Pickup address",
  drop_off_address: "Drop-off address",
  pickup_comment: "Pickup notes",
  drop_off_comment: "Drop-off notes",
  authorization: "Authorization",
  charges_per_mile: "Charge per mile",
  fixed_charges: "Fixed charge",
  trip_status: "Status",
}

export type FieldChange = { field: string; from: unknown; to: unknown }

function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => {
    if (v === "" || v === undefined) return null
    if (typeof v === "string" && /^\d{2}:\d{2}:00$/.test(v)) return v.slice(0, 5)
    if (v && typeof v === "object") return JSON.stringify(v, Object.keys(v as object).sort())
    return v
  }
  return norm(a) === norm(b)
}

/** What a patch changes on a trip, limited to the fields the history shows. OTPs and coordinates are left out. */
export function diffTrip(before: Record<string, unknown>, patch: Record<string, unknown>): FieldChange[] {
  const out: FieldChange[] = []
  for (const [field, to] of Object.entries(patch)) {
    if (!(field in TRIP_FIELD_LABEL)) continue
    const from = before[field]
    if (!same(from, to)) out.push({ field, from: from ?? null, to: to ?? null })
  }
  return out
}

/** Which history action a set of changes reads as. */
export function eventActionFor(changes: FieldChange[]): "cancelled" | "assigned" | "unassigned" | "status" | "updated" {
  if (changes.some((c) => c.field === "trip_status" && c.to === "cancelled")) return "cancelled"
  if (changes.length > 0 && changes.every((c) => c.field === "driver_id")) return changes[0].to == null ? "unassigned" : "assigned"
  if (changes.length > 0 && changes.every((c) => c.field === "trip_status")) return "status"
  return "updated"
}

export type NoShowPlan = {
  /** The patch for the trip: always cancelled, with no_show_at. */
  patch: Record<string, unknown>
  /** True when the return leg was dropped as well. */
  returnCancelled: boolean
}

/**
 * Marking a passenger a no-show. On the outbound leg of a round trip the
 * return leg is cancelled too when the org says so (the passenger never went);
 * the trip becomes cancelled either way, which the driver apps already handle.
 */
export function noShowPlan(
  trip: { trip_type: string | null; appt_completed: boolean | null },
  rules: Pick<DispatchRules, "autoCancelReturnOnNoShow">,
  nowIso: string
): NoShowPlan {
  const outbound = !(trip.trip_type === "round" && trip.appt_completed)
  const returnCancelled = trip.trip_type === "round" && outbound && rules.autoCancelReturnOnNoShow
  return {
    patch: {
      trip_status: "cancelled",
      no_show_at: nowIso,
      user_cancellation_reason: returnCancelled ? "No-show (return leg cancelled too)" : "No-show",
    },
    returnCancelled,
  }
}

/** Whether a trip's charges may still change: not when billed under a funding source that locks them. */
export function chargesLocked(trip: { billed_at: string | null }, source: { lock_charges_after_billed?: boolean | null } | null): boolean {
  return !!trip.billed_at && !!source?.lock_charges_after_billed
}
