import type {
  PaymentProfile,
  PaymentSettings,
} from "@/lib/data/payments"
import type { RevenueBasis, TripRevenue } from "@/lib/payments/revenue"

export type PaymentDistanceUnit = "mile" | "km"
export type PaymentDistanceSource = "miles_covered" | "miles" | "customer_miles"
export type PaymentRoundMode = "none" | "nearest" | "up" | "down"
export type PaymentGuaranteeBasis = "per_calendar_day" | "per_working_shift"

export type PaymentLegInput = {
  distanceCoveredMiles: number
  plannedMiles: number
  customerMiles: number
  scheduledPickup: Date | null
  actualPickup: Date | null
  actualDrop: Date | null
  waitMinutes: number | null
  deadheadMinutes: number
}

export type PaymentTripInput = {
  tripId: number
  driverId: number
  vehicleId: number | null
  tripDate: Date
  tripDateStr: string
  tripType: string
  spaceType: string
  wheelChair: boolean
  extraPassengers: number
  cancelled: boolean
  isHoliday: boolean
  outbound: PaymentLegInput
  inbound: PaymentLegInput | null
}

export type PaymentCalculation = {
  tripId: number
  driverId: number
  vehicleId: number | null
  profileId: number | null
  profileName: string | null
  profileScope: string | null
  currency: string
  skipped: boolean
  skipReason: string | null
  distanceBilled: number
  distanceUnit: PaymentDistanceUnit
  rawDistanceMiles: number
  distanceCapped: boolean
  includedDistance: number
  chargeableDistance: number
  billableMinutes: number
  baseAmount: number
  distanceAmount: number
  timeAmount: number
  waitAmount: number
  delayAmount: number
  deadheadAmount: number
  surchargeAmount: number
  subtotal: number
  multiplier: number
  multiplierBreakdown: Record<string, number>
  grossAmount: number
  netAmount: number
  minimumFareApplied: boolean
  legCount: number
  snapshot: Record<string, unknown>
  /** How the driver was paid: a rate per distance, or a share of the trip revenue. */
  payModel: "per_distance" | "revenue_share"
  /** What the payer pays the org for the trip; null when not computed. */
  tripRevenue: number | null
  revenueBasis: RevenueBasis | null
  /** Revenue minus the driver's pay for the trip (before period adjustments); null without revenue. */
  platformMargin: number | null
}

type BaseCalculation = Omit<PaymentCalculation, "payModel" | "tripRevenue" | "revenueBasis" | "platformMargin">

export const KM_PER_MILE = 1.609344

export function toMoney(value: number): number {
  return Math.round(value * 100) / 100
}

export function toQuantity(value: number): number {
  return Math.round(value * 10000) / 10000
}

export function convertMilesTo(miles: number, unit: PaymentDistanceUnit): number {
  return unit === "km" ? miles * KM_PER_MILE : miles
}

export function applyRounding(
  value: number,
  mode: PaymentRoundMode,
  increment: number
): number {
  if (!Number.isFinite(increment) || increment <= 0) return toMoney(value)
  const units = value / increment
  let rounded = value
  switch (mode) {
    case "none":
      rounded = value
      break
    case "nearest":
      rounded = Math.round(units) * increment
      break
    case "up":
      rounded = Math.ceil(units) * increment
      break
    case "down":
      rounded = Math.floor(units) * increment
      break
  }
  return toMoney(rounded)
}

function asNum(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function asNullableNum(value: unknown): number | null {
  if (value == null || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function parseTimeMinutes(timeStr: string | null | undefined, fallbackMinutes: number): number {
  if (!timeStr) return fallbackMinutes
  const parts = String(timeStr).split(":").map((p) => Number(p))
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return fallbackMinutes
  }
  return parts[0] * 60 + parts[1]
}

export function isWithinNightWindow(
  startMinutes: number,
  endMinutes: number,
  minutesOfDay: number
): boolean {
  if (minutesOfDay < 0) return false
  const start = ((startMinutes % 1440) + 1440) % 1440
  const end = ((endMinutes % 1440) + 1440) % 1440
  if (start === end) return false
  const t = ((minutesOfDay % 1440) + 1440) % 1440
  if (start < end) return t >= start && t < end
  return t >= start || t < end
}

function combineDateAndTime(
  dateStr: string | null | undefined,
  timeStr: unknown
): Date | null {
  if (!dateStr) return null
  const datePart = String(dateStr).slice(0, 10)
  const t = typeof timeStr === "string" && timeStr.trim() ? timeStr.trim() : "00:00:00"
  const normalizedTime = t.length === 5 ? `${t}:00` : t
  const d = new Date(`${datePart}T${normalizedTime}`)
  return Number.isNaN(d.getTime()) ? null : d
}

function parseTimestamp(raw: unknown): Date | null {
  if (!raw || typeof raw !== "string") return null
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

function legLoadedMinutes(leg: PaymentLegInput): number {
  if (!leg.actualPickup || !leg.actualDrop) return 0
  const diff = (leg.actualDrop.getTime() - leg.actualPickup.getTime()) / 60000
  return diff > 0 ? diff : 0
}

function legLateMinutes(leg: PaymentLegInput): number {
  if (!leg.scheduledPickup || !leg.actualPickup) return 0
  const diff = (leg.actualPickup.getTime() - leg.scheduledPickup.getTime()) / 60000
  return diff > 0 ? diff : 0
}

export function mapTripRowToPaymentInput(
  row: Record<string, unknown>,
  opts: { vehicleId?: number | null; isHoliday?: boolean } = {}
): PaymentTripInput | null {
  const tripId = asNullableNum(row.id)
  const driverId = asNullableNum(row.driver_id)
  const tripDateRaw = typeof row.trip_date === "string" ? row.trip_date.slice(0, 10) : null
  if (!tripId || !driverId || !tripDateRaw) return null

  const tripDate = new Date(`${tripDateRaw}T00:00:00`)
  if (Number.isNaN(tripDate.getTime())) return null

  const mileage =
    row.mileage && typeof row.mileage === "object" && !Array.isArray(row.mileage)
      ? (row.mileage as Record<string, unknown>)
      : null
  const pickupMileage =
    mileage?.pickup && typeof mileage.pickup === "object"
      ? (mileage.pickup as Record<string, unknown>)
      : null
  const returnMileage =
    mileage?.return && typeof mileage.return === "object"
      ? (mileage.return as Record<string, unknown>)
      : null

  const actualTime =
    row.actual_time && typeof row.actual_time === "object" && !Array.isArray(row.actual_time)
      ? (row.actual_time as Record<string, unknown>)
      : null
  const pickupActual =
    actualTime?.pickup && typeof actualTime.pickup === "object"
      ? (actualTime.pickup as Record<string, unknown>)
      : null
  const returnActual =
    actualTime?.return && typeof actualTime.return === "object"
      ? (actualTime.return as Record<string, unknown>)
      : null

  const outbound: PaymentLegInput = {
    distanceCoveredMiles: asNum(pickupMileage?.miles_covered ?? row.miles_covered, 0),
    plannedMiles: asNum(pickupMileage?.miles ?? row.miles, 0),
    customerMiles: asNum(pickupMileage?.customer_miles ?? row.customer_miles, 0),
    scheduledPickup: combineDateAndTime(tripDateRaw, row.appointment_time_only ?? row.trip_time_only),
    actualPickup: parseTimestamp(pickupActual?.pickup),
    actualDrop: parseTimestamp(pickupActual?.drop),
    waitMinutes: null,
    deadheadMinutes: 0,
  }

  const tripType = String(row.trip_type ?? "one").toLowerCase()
  const inbound: PaymentLegInput | null =
    tripType === "round"
      ? {
          distanceCoveredMiles: asNum(returnMileage?.miles_covered, 0),
          plannedMiles: asNum(returnMileage?.miles ?? row.miles, 0),
          customerMiles: asNum(returnMileage?.customer_miles ?? row.customer_miles, 0),
          scheduledPickup: combineDateAndTime(
            typeof row.return_appointment_date === "string"
              ? row.return_appointment_date
              : tripDateRaw,
            row.return_appointment_time_only
          ),
          actualPickup: parseTimestamp(returnActual?.pickup),
          actualDrop: parseTimestamp(returnActual?.drop),
          waitMinutes: null,
          deadheadMinutes: 0,
        }
      : null

  const extraRaw = row.extra_passengers
  let extraPassengers = 0
  if (typeof extraRaw === "number") extraPassengers = extraRaw
  else if (Array.isArray(extraRaw)) extraPassengers = extraRaw.length
  else if (typeof extraRaw === "string") extraPassengers = Number(extraRaw.trim()) || 0

  return {
    tripId,
    driverId,
    vehicleId: opts.vehicleId ?? null,
    tripDate,
    tripDateStr: tripDateRaw,
    tripType,
    spaceType: String(row.space_type ?? "amb").toLowerCase(),
    wheelChair: Boolean(row.wheel_chair),
    extraPassengers,
    cancelled: String(row.trip_status ?? "").toLowerCase() === "cancelled",
    isHoliday: Boolean(opts.isHoliday),
    outbound,
    inbound,
  }
}

export function profileMatchesTrip(
  profile: PaymentProfile,
  trip: PaymentTripInput
): boolean {
  if (!profile.is_active) return false
  if (profile.scope === "vehicle" && profile.vehicle_id !== trip.vehicleId) return false
  if (profile.scope === "driver" && profile.driver_id !== trip.driverId) return false
  if (profile.effective_from && trip.tripDateStr < profile.effective_from.slice(0, 10)) {
    return false
  }
  if (profile.effective_to && trip.tripDateStr > profile.effective_to.slice(0, 10)) {
    return false
  }
  return true
}

export function resolvePaymentProfile(
  profiles: PaymentProfile[],
  trip: PaymentTripInput,
  defaultProfileId?: number | null
): PaymentProfile | null {
  function bestOfScope(scope: string): PaymentProfile | null {
    let best: PaymentProfile | null = null
    for (const p of profiles) {
      if (p.scope !== scope || !profileMatchesTrip(p, trip)) continue
      if (!best) {
        best = p
        continue
      }
      const pOrder = p.priority ?? 100
      const bOrder = best.priority ?? 100
      if (pOrder < bOrder || (pOrder === bOrder && p.id > best.id)) {
        best = p
      }
    }
    return best
  }

  const byVehicle = bestOfScope("vehicle")
  if (byVehicle) return byVehicle
  const byDriver = bestOfScope("driver")
  if (byDriver) return byDriver
  const byDefault = bestOfScope("default")
  if (byDefault) return byDefault
  if (defaultProfileId) {
    const fallback = profiles.find((p) => p.id === defaultProfileId && p.is_active)
    if (fallback) return fallback
  }
  return null
}

function getTripDistanceMiles(
  trip: PaymentTripInput,
  source: PaymentDistanceSource
): number {
  const legs = trip.inbound ? [trip.outbound, trip.inbound] : [trip.outbound]
  if (source === "miles_covered") {
    return legs.reduce((sum, l) => sum + Math.max(0, l.distanceCoveredMiles), 0)
  }
  if (source === "miles") {
    return Math.max(...legs.map((l) => Math.max(0, l.plannedMiles)), 0)
  }
  return Math.max(...legs.map((l) => Math.max(0, l.customerMiles)), 0)
}

/**
 * Driver pay for one trip under its profile, with the trip's revenue and the org's margin
 * attached when `revenue` is given. Revenue-share profiles need the revenue; without it (or
 * with none) the trip is skipped so the gap is visible in the run instead of paying 0.
 */
export function calculateTripPayment(
  trip: PaymentTripInput,
  profile: PaymentProfile | null,
  revenue: TripRevenue | null = null
): PaymentCalculation {
  const payModel = profile?.pay_model === "revenue_share" ? "revenue_share" : "per_distance"
  const calc: BaseCalculation =
    profile && payModel === "revenue_share" && !trip.cancelled
      ? calculateRevenueShare(trip, profile, revenue)
      : calculateByRate(trip, profile)
  const tripRevenueAmount = revenue ? revenue.amount : null
  const platformMargin = revenue && !calc.skipped ? toMoney(revenue.amount - calc.netAmount) : null
  return {
    ...calc,
    payModel,
    tripRevenue: tripRevenueAmount,
    revenueBasis: revenue?.basis ?? null,
    platformMargin,
    snapshot: {
      ...calc.snapshot,
      pay_model: payModel,
      ...(revenue
        ? {
            trip_revenue: revenue.amount,
            revenue_basis: revenue.basis,
            revenue_miles: toQuantity(revenue.miles),
            revenue_rates: { fixed: revenue.rates.fixed, per_mile: revenue.rates.perMile },
            platform_margin: platformMargin,
          }
        : {}),
    },
  }
}

function zeroCalculation(
  trip: PaymentTripInput,
  profile: PaymentProfile,
  distanceUnit: PaymentDistanceUnit,
  currency: string
): BaseCalculation {
  return {
    tripId: trip.tripId,
    driverId: trip.driverId,
    vehicleId: trip.vehicleId,
    profileId: profile.id,
    profileName: profile.name,
    profileScope: profile.scope,
    currency,
    skipped: false,
    skipReason: null,
    distanceBilled: 0,
    distanceUnit,
    rawDistanceMiles: 0,
    distanceCapped: false,
    includedDistance: 0,
    chargeableDistance: 0,
    billableMinutes: 0,
    baseAmount: 0,
    distanceAmount: 0,
    timeAmount: 0,
    waitAmount: 0,
    delayAmount: 0,
    deadheadAmount: 0,
    surchargeAmount: 0,
    subtotal: 0,
    multiplier: 1,
    multiplierBreakdown: {},
    grossAmount: 0,
    netAmount: 0,
    minimumFareApplied: false,
    legCount: trip.inbound ? 2 : 1,
    snapshot: {},
  }
}

/** Revenue share: the driver earns `revenue_share_percent` of what the payer pays for the trip. */
function calculateRevenueShare(
  trip: PaymentTripInput,
  profile: PaymentProfile,
  revenue: TripRevenue | null
): BaseCalculation {
  const distanceUnit: PaymentDistanceUnit = profile.distance_unit === "km" ? "km" : "mile"
  const currency = profile.currency || "USD"
  const base = zeroCalculation(trip, profile, distanceUnit, currency)
  const percent = Math.min(100, Math.max(0, asNum(profile.revenue_share_percent, 0)))

  if (!revenue || revenue.amount <= 0) {
    const reason =
      "No trip revenue to share: set rates on the trip, its funding source, or the org defaults"
    return {
      ...base,
      skipped: true,
      skipReason: reason,
      snapshot: { profile_id: profile.id, profile_name: profile.name, skipped: true, skip_reason: reason },
    }
  }

  const roundMode: PaymentRoundMode =
    profile.round_mode === "none" || profile.round_mode === "up" || profile.round_mode === "down"
      ? profile.round_mode
      : "nearest"
  const roundIncrement = asNum(profile.round_increment, 0.01)
  const minimumFare = asNum(profile.minimum_fare, 0)

  const share = toMoney((revenue.amount * percent) / 100)
  let netAmount = applyRounding(share, roundMode, roundIncrement)
  let minimumFareApplied = false
  if (netAmount < minimumFare) {
    netAmount = toMoney(minimumFare)
    minimumFareApplied = true
  }
  const distance = toQuantity(convertMilesTo(revenue.miles, distanceUnit))

  return {
    ...base,
    distanceBilled: distance,
    rawDistanceMiles: toQuantity(revenue.miles),
    chargeableDistance: distance,
    // The share is earned on the trip's (distance-based) revenue, so it is reported as the distance amount.
    distanceAmount: share,
    subtotal: share,
    grossAmount: share,
    netAmount,
    minimumFareApplied,
    snapshot: {
      profile_id: profile.id,
      profile_name: profile.name,
      profile_scope: profile.scope,
      currency,
      distance_unit: distanceUnit,
      distance_billed: distance,
      revenue_share_percent: percent,
      revenue_share_amount: share,
      gross_amount: share,
      net_amount: netAmount,
      minimum_fare_applied: minimumFareApplied,
    },
  }
}

function calculateByRate(
  trip: PaymentTripInput,
  profile: PaymentProfile | null
): BaseCalculation {
  const legs = trip.inbound ? [trip.outbound, trip.inbound] : [trip.outbound]

  if (!profile) {
    return {
      tripId: trip.tripId,
      driverId: trip.driverId,
      vehicleId: trip.vehicleId,
      profileId: null,
      profileName: null,
      profileScope: null,
      currency: "USD",
      skipped: true,
      skipReason: "No payment profile matched this trip",
      distanceBilled: 0,
      distanceUnit: "mile",
      rawDistanceMiles: 0,
      distanceCapped: false,
      includedDistance: 0,
      chargeableDistance: 0,
      billableMinutes: 0,
      baseAmount: 0,
      distanceAmount: 0,
      timeAmount: 0,
      waitAmount: 0,
      delayAmount: 0,
      deadheadAmount: 0,
      surchargeAmount: 0,
      subtotal: 0,
      multiplier: 1,
      multiplierBreakdown: {},
      grossAmount: 0,
      netAmount: 0,
      minimumFareApplied: false,
      legCount: legs.length,
      snapshot: { skipped: true, skip_reason: "No payment profile matched this trip" },
    }
  }

  const distanceUnit: PaymentDistanceUnit =
    profile.distance_unit === "km" ? "km" : "mile"
  const distanceSource: PaymentDistanceSource =
    profile.distance_source === "miles" || profile.distance_source === "customer_miles"
      ? profile.distance_source
      : "miles_covered"
  const roundMode: PaymentRoundMode =
    profile.round_mode === "none" ||
    profile.round_mode === "up" ||
    profile.round_mode === "down"
      ? profile.round_mode
      : "nearest"
  const roundIncrement = asNum(profile.round_increment, 0.01)
  const minimumFare = asNum(profile.minimum_fare, 0)
  const currency = profile.currency || "USD"

  if (trip.cancelled) {
    if (!profile.pay_cancelled_trips) {
      return {
        tripId: trip.tripId,
        driverId: trip.driverId,
        vehicleId: trip.vehicleId,
        profileId: profile.id,
        profileName: profile.name,
        profileScope: profile.scope,
        currency,
        skipped: true,
        skipReason: "Cancelled trip is not payable under this profile",
        distanceBilled: 0,
        distanceUnit,
        rawDistanceMiles: 0,
        distanceCapped: false,
        includedDistance: 0,
        chargeableDistance: 0,
        billableMinutes: 0,
        baseAmount: 0,
        distanceAmount: 0,
        timeAmount: 0,
        waitAmount: 0,
        delayAmount: 0,
        deadheadAmount: 0,
        surchargeAmount: 0,
        subtotal: 0,
        multiplier: 1,
        multiplierBreakdown: {},
        grossAmount: 0,
        netAmount: 0,
        minimumFareApplied: false,
        legCount: legs.length,
        snapshot: {
          profile_id: profile.id,
          profile_name: profile.name,
          skipped: true,
          skip_reason: "Cancelled trip is not payable under this profile",
        },
      }
    }

    let fee = applyRounding(asNum(profile.cancellation_fee, 0), roundMode, roundIncrement)
    let minimumFareApplied = false
    if (fee < minimumFare) {
      fee = toMoney(minimumFare)
      minimumFareApplied = true
    }

    return {
      tripId: trip.tripId,
      driverId: trip.driverId,
      vehicleId: trip.vehicleId,
      profileId: profile.id,
      profileName: profile.name,
      profileScope: profile.scope,
      currency,
      skipped: false,
      skipReason: "Cancelled trip paid as cancellation fee",
      distanceBilled: 0,
      distanceUnit,
      rawDistanceMiles: 0,
      distanceCapped: false,
      includedDistance: 0,
      chargeableDistance: 0,
      billableMinutes: 0,
      baseAmount: fee,
      distanceAmount: 0,
      timeAmount: 0,
      waitAmount: 0,
      delayAmount: 0,
      deadheadAmount: 0,
      surchargeAmount: 0,
      subtotal: fee,
      multiplier: 1,
      multiplierBreakdown: {},
      grossAmount: fee,
      netAmount: fee,
      minimumFareApplied,
      legCount: legs.length,
      snapshot: {
        profile_id: profile.id,
        profile_name: profile.name,
        profile_scope: profile.scope,
        skipped: false,
        skip_reason: "Cancelled trip paid as cancellation fee",
        net_amount: fee,
        minimum_fare_applied: minimumFareApplied,
      },
    }
  }

  const rawMiles = getTripDistanceMiles(trip, distanceSource)
  const converted = convertMilesTo(rawMiles, distanceUnit)
  const maxDistance = asNullableNum(profile.max_billable_distance)
  let billableDistance = toQuantity(converted)
  let distanceCapped = false
  if (maxDistance !== null && converted > maxDistance) {
    billableDistance = toQuantity(maxDistance)
    distanceCapped = true
  }

  const includedDistance = asNum(profile.included_distance, 0)
  const chargeableDistance = Math.max(0, billableDistance - includedDistance)
  const distanceAmount = toMoney(chargeableDistance * asNum(profile.per_unit_rate, 0))

  let loadedMinutes = legs.reduce((sum, l) => sum + legLoadedMinutes(l), 0)
  const maxMinutes = asNullableNum(profile.max_billable_minutes)
  if (maxMinutes !== null && loadedMinutes > maxMinutes) {
    loadedMinutes = maxMinutes
  }
  const timeAmount = toMoney(loadedMinutes * asNum(profile.per_minute_rate, 0))

  const waitMinutes = legs.reduce((sum, l) => sum + (l.waitMinutes ?? 0), 0)
  const billableWait = Math.max(0, waitMinutes - asNum(profile.free_wait_minutes, 0))
  const waitAmount = toMoney(billableWait * asNum(profile.wait_time_rate, 0))

  const lateMinutes = legs.reduce((sum, l) => sum + legLateMinutes(l), 0)
  const billableDelay = Math.max(0, lateMinutes - asNum(profile.delay_threshold_minutes, 0))
  const delayAmount = toMoney(billableDelay * asNum(profile.delay_rate, 0))

  const deadheadMinutes = legs.reduce((sum, l) => sum + l.deadheadMinutes, 0)
  const deadheadAmount = toMoney(deadheadMinutes * asNum(profile.deadhead_rate, 0))

  let surcharge = 0
  const isStretcher = trip.spaceType === "str"
  const isAccessible = trip.wheelChair || trip.spaceType === "wch"
  if (isStretcher && (profile.stretcher_replaces_accessible ?? true)) {
    surcharge += asNum(profile.stretcher_surcharge, 0)
  } else {
    if (isAccessible) surcharge += asNum(profile.accessible_surcharge, 0)
    if (isStretcher) surcharge += asNum(profile.stretcher_surcharge, 0)
  }
  if (trip.extraPassengers > 0) {
    surcharge += asNum(profile.extra_passenger_surcharge, 0)
  }
  const surchargeAmount = toMoney(surcharge)

  const baseFare = toMoney(asNum(profile.base_fare, 0))
  const subtotal = toMoney(
    baseFare +
      distanceAmount +
      timeAmount +
      waitAmount +
      delayAmount +
      deadheadAmount +
      surchargeAmount
  )

  const multiplierBreakdown: Record<string, number> = {}
  let multiplier = 1

  const stamp = trip.outbound.actualPickup ?? trip.outbound.scheduledPickup
  const pickupMinutes = stamp ? stamp.getHours() * 60 + stamp.getMinutes() : -1
  const nightStart = parseTimeMinutes(profile.night_start, 21 * 60)
  const nightEnd = parseTimeMinutes(profile.night_end, 6 * 60)

  if (isWithinNightWindow(nightStart, nightEnd, pickupMinutes)) {
    const nightMul = asNum(profile.night_multiplier, 1)
    multiplier *= nightMul
    multiplierBreakdown.night = nightMul
  }

  const dayOfWeek = trip.tripDate.getDay() // 0 Sun, 6 Sat
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    const weekendMul = asNum(profile.weekend_multiplier, 1)
    multiplier *= weekendMul
    multiplierBreakdown.weekend = weekendMul
  }

  if (trip.isHoliday) {
    const holidayMul = asNum(profile.holiday_multiplier, 1)
    multiplier *= holidayMul
    multiplierBreakdown.holiday = holidayMul
  }

  if (trip.tripType === "round") {
    const roundMul = asNum(profile.round_trip_multiplier, 1)
    multiplier *= roundMul
    multiplierBreakdown.round_trip = roundMul
  }

  const grossAmount = toMoney(subtotal * multiplier)
  let netAmount = applyRounding(grossAmount, roundMode, roundIncrement)
  let minimumFareApplied = false
  if (netAmount < minimumFare) {
    netAmount = toMoney(minimumFare)
    minimumFareApplied = true
  }

  const snapshot = {
    profile_id: profile.id,
    profile_name: profile.name,
    profile_scope: profile.scope,
    currency,
    distance_source: distanceSource,
    distance_unit: distanceUnit,
    leg_count: legs.length,
    raw_distance_miles: toQuantity(rawMiles),
    distance_billed: billableDistance,
    distance_capped: distanceCapped,
    included_distance: toQuantity(includedDistance),
    chargeable_distance: toQuantity(chargeableDistance),
    billable_minutes: toQuantity(loadedMinutes),
    base_amount: baseFare,
    distance_amount: distanceAmount,
    time_amount: timeAmount,
    wait_amount: waitAmount,
    delay_amount: delayAmount,
    deadhead_amount: deadheadAmount,
    surcharge_amount: surchargeAmount,
    subtotal,
    multiplier: toQuantity(multiplier),
    multiplier_breakdown: multiplierBreakdown,
    gross_amount: grossAmount,
    net_amount: netAmount,
    minimum_fare_applied: minimumFareApplied,
  }

  return {
    tripId: trip.tripId,
    driverId: trip.driverId,
    vehicleId: trip.vehicleId,
    profileId: profile.id,
    profileName: profile.name,
    profileScope: profile.scope,
    currency,
    skipped: false,
    skipReason: null,
    distanceBilled: billableDistance,
    distanceUnit,
    rawDistanceMiles: toQuantity(rawMiles),
    distanceCapped,
    includedDistance: toQuantity(includedDistance),
    chargeableDistance: toQuantity(chargeableDistance),
    billableMinutes: toQuantity(loadedMinutes),
    baseAmount: baseFare,
    distanceAmount,
    timeAmount,
    waitAmount,
    delayAmount,
    deadheadAmount,
    surchargeAmount,
    subtotal,
    multiplier: toQuantity(multiplier),
    multiplierBreakdown,
    grossAmount,
    netAmount,
    minimumFareApplied,
    legCount: legs.length,
    snapshot,
  }
}

export function buildGuaranteeTopups(
  calculations: Array<{ trip: PaymentTripInput; calc: PaymentCalculation }>,
  profilesById: Map<number, PaymentProfile>
): Map<number, number> {
  // Group per driver by day or contiguous working shift, then credit uplift to the first trip of a group that is below daily_guarantee.
  const driverMap = new Map<number, Array<{ trip: PaymentTripInput; calc: PaymentCalculation }>>()
  for (const entry of calculations) {
    if (entry.calc.skipped || !entry.calc.profileId) continue
    const list = driverMap.get(entry.trip.driverId) ?? []
    list.push(entry)
    driverMap.set(entry.trip.driverId, list)
  }

  const uplifts = new Map<number, number>()

  for (const entries of driverMap.values()) {
    const firstProfile = profilesById.get(entries[0].calc.profileId!)
    const guarantee = asNum(firstProfile?.daily_guarantee, 0)
    if (guarantee <= 0) continue

    const basis = firstProfile?.guarantee_basis ?? "per_calendar_day"
    const gapMinutes = asNum(firstProfile?.guarantee_shift_gap_minutes, 480)
    const roundMode: PaymentRoundMode =
      firstProfile?.round_mode === "none" ||
      firstProfile?.round_mode === "up" ||
      firstProfile?.round_mode === "down"
        ? firstProfile.round_mode
        : "nearest"
    const roundIncrement = asNum(firstProfile?.round_increment, 0.01)

    const groups = new Map<string, Array<{ trip: PaymentTripInput; calc: PaymentCalculation }>>()

    if (basis === "per_working_shift") {
      const sorted = [...entries].sort((a, b) => {
        const aTime = a.trip.outbound.actualPickup ?? a.trip.outbound.scheduledPickup ?? a.trip.tripDate
        const bTime = b.trip.outbound.actualPickup ?? b.trip.outbound.scheduledPickup ?? b.trip.tripDate
        return aTime.getTime() - bTime.getTime()
      })
      let currentKey = ""
      let previousEnd: Date | null = null
      for (const item of sorted) {
        const start = item.trip.outbound.actualPickup ?? item.trip.outbound.scheduledPickup
        const end = item.trip.outbound.actualDrop ?? start
        const newShift =
          !previousEnd ||
          !start ||
          (start.getTime() - previousEnd.getTime()) / 60000 > gapMinutes
        if (newShift) {
          currentKey = `${item.trip.driverId}_${start ? start.getTime() : item.trip.tripDateStr}`
          groups.set(currentKey, [])
        }
        groups.get(currentKey)!.push(item)
        if (end && (!previousEnd || end.getTime() > previousEnd.getTime())) {
          previousEnd = end
        }
      }
    } else {
      for (const item of entries) {
        const key = `${item.trip.driverId}_${item.trip.tripDateStr}`
        const g = groups.get(key) ?? []
        g.push(item)
        groups.set(key, g)
      }
    }

    for (const groupItems of groups.values()) {
      const total = groupItems.reduce((sum, x) => sum + x.calc.netAmount, 0)
      if (total < guarantee) {
        const floored = applyRounding(guarantee, roundMode, roundIncrement)
        const uplift = toMoney(Math.max(0, floored - total))
        if (uplift > 0) {
          const anchor = groupItems[0]
          uplifts.set(anchor.trip.tripId, uplift)
        }
      }
    }
  }

  return uplifts
}

export function suggestPeriodLabel(
  start: string,
  end: string,
  frequency: string,
  settings?: PaymentSettings | null
): string {
  const s = new Date(`${start}T00:00:00`)
  const e = new Date(`${end}T00:00:00`)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${start} to ${end}`
  }
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
  const yr = e.getFullYear()
  const prefix =
    frequency === "monthly"
      ? new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(s)
      : `${fmt.format(s)} - ${fmt.format(e)}, ${yr}`
  return settings?.currency ? `${prefix}` : prefix
}
