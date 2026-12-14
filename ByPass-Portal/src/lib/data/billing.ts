import "server-only"

import { billableMiles, toAmount, type BillKind } from "@/lib/billing/bill"
import { createClient } from "@/lib/supabase/server"
import { getDispatchRules, getFundingSourceRules, ratesForSource } from "@/lib/data/dispatch-settings"
import { getDriverSignatures, getTripSignatures, type TripSignatures } from "@/lib/data/signatures"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { readOrgMetrics } from "@/lib/data/org-metrics"
import { activeProfiles, getSourceBillingProfiles } from "@/lib/data/source-billing"
import { profileChargeForRow } from "@/lib/billing/source-profile"
import { presentText } from "@/lib/trips/legs"
import { reportLegs, tripVerified, type ReportLeg } from "@/lib/reports/trip-legs"
import type { BillingAddress, DispatchRules } from "@/lib/dispatch/rules"
import type { SpaceType, TripStatus, TripType } from "@/lib/supabase/database.types"
import type { ReportDriverOption, ReportOption } from "@/lib/data/reports"

/** Who a bill is addressed to, as printed in its "Bill to" / "Pay to" block. */
export type BillParty = {
  id: number
  name: string
  /** Address and contact lines, already formatted, in print order. */
  details: Array<{ label: string; value: string }>
}

/** One leg's service record: actual times and the passenger's signature. */
export type BillLeg = ReportLeg & {
  /** data: URL of the passenger's drawn signature, when images were loaded. */
  signatureImage: string | null
}

/** A driver who appears on a bill, with the signature on their user record. */
export type BillDriver = {
  id: number
  name: string
  license: string | null
  signature: string | null
}

/** One trip on a funding-source or passenger invoice. */
export type BillTripLine = {
  tripId: number
  tripNumber: string
  date: string | null
  time: string | null
  status: TripStatus | null
  tripType: TripType | null
  spaceType: SpaceType | null
  passengerName: string
  clientCode: string | null
  /** Passenger's date of birth (yyyy-mm-dd), for claim files. */
  dob: string | null
  driverName: string | null
  fundingSourceName: string | null
  authorization: string | null
  pickup: string
  dropoff: string
  miles: number
  perMile: number | null
  fixed: number | null
  /** When the trip went on an invoice (marked billed), or null. */
  billedAt: string | null
  /** The contractor source's billing profile priced this trip (amount per its rates), or null. */
  profile: { name: string; amount: number; miles: number } | null
  driverId: number | null
  /** Outbound, then the return for a round trip. */
  legs: BillLeg[]
  /** Completed, with actual pickup / drop-off and a passenger signature on every leg. */
  verified: boolean
}

/** One trip on a driver pay statement: the computed payout where there is one. */
export type DriverPayLine = {
  tripId: number
  tripNumber: string
  date: string | null
  passengerName: string
  pickup: string
  dropoff: string
  miles: number
  base: number
  distance: number
  extras: number
  adjustments: number
  deductions: number
  gross: number
  net: number
  paid: number
  isPaid: boolean
  /** False when the trip was completed but payouts haven't been computed for it. */
  computed: boolean
  legs: BillLeg[]
  verified: boolean
}

/** What every bill carries besides its lines. */
type BillCommon = {
  /** The issuing organization's billing details (address, phone, NPI, Tax ID) for the "From" block. */
  issuer: Array<{ label: string; value: string }>
  /** Drivers on the bill (for a driver statement, that driver), with their signatures. */
  drivers: BillDriver[]
  /** The org's IANA zone: actual times print in it. */
  timeZone: string
  /** False when the period has too many trips to embed signature images (signed / e-verified still shows). */
  signatureImages: boolean
}

export type BillData = BillCommon &
  (
  | {
      kind: "source" | "passenger"
      party: BillParty | null
      trips: BillTripLine[]
      currency: string
      /** Rates for trips without their own: the funding source's rate card, else the org's defaults. */
      defaultRates: { perMile: number; fixed: number }
      /** The funding source's co-pay per trip (paid by the passenger), or null. */
      copay: number | null
      /** False on a database without trips.billed_at (migration not applied). */
      billingEnabled: boolean
      /** Identifiers for an 837P claim draft (funding-source invoices only). */
      claim: { npi: string | null; taxId: string | null; address: BillingAddress | null; payerId: string | null } | null
    }
  | { kind: "driver"; party: BillParty | null; pay: DriverPayLine[]; currency: string }
  )

type Options = {
  drivers: ReportDriverOption[]
  passengers: ReportOption[]
  fundingSources: ReportOption[]
  timeZone?: string
}

const LIMIT = 1000
/** Up to this many trips, passenger signature images are embedded in the bill. */
export const BILL_SIGNATURE_IMAGE_LIMIT = 300

function addressLine(json: unknown): string {
  if (!json || typeof json !== "object" || Array.isArray(json)) return "—"
  const j = json as Record<string, unknown>
  const parts = [j.street, j.city, j.state, j.zipcode].map((v) => String(v ?? "").trim()).filter(Boolean)
  return parts.length > 0 ? parts.join(", ") : "—"
}

function detail(label: string, value: string | null | undefined) {
  const v = (value ?? "").trim()
  return v ? [{ label, value: v }] : []
}

const TRIP_COLUMNS =
  "id, trip_number, trip_date, trip_time_only, appointment_time_only, return_trip_date, return_trip_time_only, return_appointment_time_only, trip_status, trip_type, space_type, passenger_id, driver_id, funding_source, authorization, pick_up_address, drop_off_address, mileage, charges_per_mile, fixed_charges, actual_time, signature_timestamp, wheel_chair, extra_passengers"

type TripRow = {
  id: number
  trip_type: string | null
  trip_status: string | null
  trip_date: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_date: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  pick_up_address: unknown
  drop_off_address: unknown
  mileage: unknown
  actual_time: unknown
  signature_timestamp: unknown
}

/** A trip's legs with their service record, and whether it counts as verified. */
function serviceRecord(r: TripRow, sig: TripSignatures | undefined): { legs: BillLeg[]; verified: boolean } {
  const legs = reportLegs({
    tripType: r.trip_type,
    pickUpAddress: r.pick_up_address,
    dropOffAddress: r.drop_off_address,
    tripTime: r.trip_time_only,
    appointmentTime: r.appointment_time_only,
    returnTripTime: r.return_trip_time_only,
    returnAppointmentTime: r.return_appointment_time_only,
    tripDate: r.trip_date,
    returnTripDate: r.return_trip_date,
    mileage: r.mileage,
    actualTime: r.actual_time,
    signatureTimestamp: r.signature_timestamp,
    hasApptSign: !!sig?.hasAppt,
    hasReturnSign: !!sig?.hasReturn,
  }).map((l) => ({
    ...l,
    signatureImage: l.signature === "appt" ? (sig?.appt ?? null) : l.signature === "return" ? (sig?.ret ?? null) : null,
  }))
  return { legs, verified: tripVerified(r.trip_status, legs) }
}

/** The "From" block: the org's billing address, phone, NPI and Tax ID from Dispatch rules. */
function issuerDetails(rules: DispatchRules): Array<{ label: string; value: string }> {
  const a = rules.billingAddress
  const cityLine = a ? [a.city, [a.state, a.zipcode].filter(Boolean).join(" ")].filter(Boolean).join(", ") : ""
  return [
    ...detail("Address", a ? [a.street, cityLine].filter(Boolean).join(", ") : null),
    ...detail("Phone", a?.phone),
    ...detail("NPI", rules.billingNpi),
    ...detail("Tax ID", rules.billingTaxId),
  ]
}

/**
 * Everything one bill needs: who it is for and the trips (or payouts) in the
 * period. Funding-source and passenger invoices list every trip that wasn't
 * cancelled (the page lets you narrow to completed ones); a driver statement
 * lists the driver's completed trips with their computed payouts.
 */
export async function getBillData(
  orgId: number,
  kind: BillKind,
  partyId: number,
  range: { from: string; to: string },
  options: Options
): Promise<BillData> {
  const supabase = await createClient()
  const passengerName = new Map(options.passengers.map((p) => [p.id, p.name]))
  const driverName = new Map(options.drivers.map((d) => [d.id, d.name]))
  const sourceName = new Map(options.fundingSources.map((s) => [s.id, s.name]))

  let tripsQuery = supabase
    .from("trips")
    .select(TRIP_COLUMNS)
    .eq("org_id", orgId)
    .gte("trip_date", range.from)
    .lte("trip_date", range.to)
    .order("trip_date", { ascending: true })
    .order("trip_time_only", { ascending: true })
    .limit(LIMIT)
  // `neq` alone would also drop trips with no status yet.
  const notCancelled = "trip_status.is.null,trip_status.neq.cancelled"
  if (kind === "source") tripsQuery = tripsQuery.eq("funding_source", partyId).or(notCancelled)
  if (kind === "passenger") tripsQuery = tripsQuery.eq("passenger_id", partyId).or(notCancelled)
  if (kind === "driver") tripsQuery = tripsQuery.eq("driver_id", partyId).eq("trip_status", "completed")

  const [party, { data: trips }, rules] = await Promise.all([
    getParty(orgId, kind, partyId, options),
    tripsQuery,
    getDispatchRules(supabase, orgId),
  ])
  const rows = trips ?? []
  const timeZone = options.timeZone ?? "UTC"

  /** Signatures (images for a modest period) and the drivers' own signatures, for the given trips. */
  async function verification(list: Array<{ id: number; driver_id: number | null }>) {
    const signatureImages = list.length <= BILL_SIGNATURE_IMAGE_LIMIT
    const driverIds = kind === "driver" ? [partyId] : list.map((t) => t.driver_id).filter((id): id is number => id != null)
    const [sigs, driverSigs] = await Promise.all([
      getTripSignatures(supabase, orgId, list.map((t) => t.id), signatureImages),
      getDriverSignatures(supabase, orgId, driverIds),
    ])
    const drivers: BillDriver[] = [...new Set(driverIds)]
      .map((id) => ({
        id,
        name: driverName.get(id) ?? `Driver #${id}`,
        license: driverSigs.get(id)?.license ?? null,
        signature: driverSigs.get(id)?.signature ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return { sigs, drivers, signatureImages }
  }

  // Member / client codes, which brokers need on every line.
  const passengerIds = [...new Set(rows.map((r) => r.passenger_id).filter((id): id is number => id != null))]
  const { data: passengerRows } = passengerIds.length
    ? await supabase.from("passengers").select("id, client_code, dob").eq("org_id", orgId).in("id", passengerIds)
    : { data: [] }
  const clientCode = new Map((passengerRows ?? []).map((p) => [p.id, p.client_code ?? null]))
  const dob = new Map((passengerRows ?? []).map((p) => [p.id, p.dob ? p.dob.slice(0, 10) : null]))

  if (kind !== "driver") {
    const tripSourceIds = [...new Set(rows.map((r) => r.funding_source).filter((id): id is number => id != null))]
    const [sources, billed, payer, checks, profiles, metrics] = await Promise.all([
      kind === "source" ? getFundingSourceRules(supabase, orgId, [partyId]) : Promise.resolve(null),
      rows.length
        ? supabase.from("trips").select("id, billed_at").eq("org_id", orgId).in("id", rows.map((r) => r.id))
        : Promise.resolve({ data: [] as { id: number; billed_at: string | null }[], error: null }),
      // payer_id comes in a later migration; a missing column reads as "not set".
      kind === "source"
        ? supabase.from("funding_sources").select("payer_id").eq("org_id", orgId).eq("id", partyId).maybeSingle()
        : Promise.resolve({ data: null }),
      verification(rows),
      getSourceBillingProfiles(supabase, orgId, tripSourceIds).then(activeProfiles),
      readOrgMetrics(supabase, orgId),
    ])
    const source = sources?.get(partyId) ?? null
    const billingEnabled = !(billed.error && missingColumn(billed.error) === "billed_at")
    const billedAt = new Map(((billed.data ?? []) as { id: number; billed_at: string | null }[]).map((b) => [b.id, b.billed_at]))
    return {
      kind,
      party,
      issuer: issuerDetails(rules),
      drivers: checks.drivers,
      timeZone,
      signatureImages: checks.signatureImages,
      currency: metrics.currency,
      defaultRates: ratesForSource(source, rules),
      copay: source?.copay ?? null,
      billingEnabled,
      claim:
        kind === "source"
          ? {
              npi: rules.billingNpi,
              taxId: rules.billingTaxId,
              address: rules.billingAddress,
              payerId: (payer.data as { payer_id?: string | null } | null)?.payer_id?.trim() || null,
            }
          : null,
      trips: rows.map((r) => ({
        tripId: r.id,
        tripNumber: r.trip_number || String(r.id),
        date: r.trip_date,
        time: r.trip_time_only,
        status: r.trip_status,
        tripType: r.trip_type,
        spaceType: r.space_type,
        passengerName: (r.passenger_id && passengerName.get(r.passenger_id)) || "—",
        clientCode: r.passenger_id ? (clientCode.get(r.passenger_id) ?? null) : null,
        dob: r.passenger_id ? (dob.get(r.passenger_id) ?? null) : null,
        driverName: r.driver_id ? (driverName.get(r.driver_id) ?? null) : null,
        fundingSourceName: r.funding_source ? (sourceName.get(r.funding_source) ?? null) : null,
        authorization: presentText(r.authorization),
        pickup: addressLine(r.pick_up_address),
        dropoff: addressLine(r.drop_off_address),
        miles: billableMiles(r.mileage),
        perMile: r.charges_per_mile != null && r.charges_per_mile !== "" ? toAmount(r.charges_per_mile) : null,
        fixed: r.fixed_charges != null && r.fixed_charges !== "" ? toAmount(r.fixed_charges) : null,
        billedAt: billedAt.get(r.id) ?? null,
        profile: (() => {
          const p = r.funding_source ? profiles.get(r.funding_source) : undefined
          const price = profileChargeForRow({ ...r, billed_at: billedAt.get(r.id) ?? null }, p)
          return p && price ? { name: p.name, amount: price.amount, miles: price.miles } : null
        })(),
        driverId: r.driver_id,
        ...serviceRecord(r, checks.sigs.get(r.id)),
      })),
    }
  }

  const { data: items } = await supabase
    .from("payment_run_items")
    .select(
      "trip_id, trip_date, currency, distance_billed, base_amount, distance_amount, time_amount, wait_amount, delay_amount, surcharge_amount, deadhead_amount, adjustment_amount, deduction_amount, gross_amount, net_amount, paid_amount, is_paid"
    )
    .eq("org_id", orgId)
    .eq("driver_id", partyId)
    .gte("trip_date", range.from)
    .lte("trip_date", range.to)
    .limit(LIMIT)

  type Item = NonNullable<typeof items>[number]
  const itemsByTrip = new Map<number, Item[]>()
  const orphanItems: Item[] = []
  for (const it of items ?? []) {
    if (it.trip_id == null) orphanItems.push(it)
    else itemsByTrip.set(it.trip_id, [...(itemsByTrip.get(it.trip_id) ?? []), it])
  }

  const tripById = new Map(rows.map((r) => [r.id, r]))
  // Payouts for trips outside the completed list (e.g. status changed later) still belong here.
  const extraTripIds = [...itemsByTrip.keys()].filter((id) => !tripById.has(id))
  if (extraTripIds.length > 0) {
    const { data: extra } = await supabase.from("trips").select(TRIP_COLUMNS).eq("org_id", orgId).in("id", extraTripIds)
    for (const r of extra ?? []) tripById.set(r.id, r)
  }

  const sum = (list: Item[], pick: (i: Item) => unknown) => list.reduce((s, i) => s + toAmount(pick(i)), 0)
  const tripIds = [...new Set([...rows.map((r) => r.id), ...itemsByTrip.keys()])]
  const checks = await verification([...tripById.values()])
  const pay: DriverPayLine[] = tripIds.map((id) => {
    const r = tripById.get(id)
    const list = itemsByTrip.get(id) ?? []
    const computed = list.length > 0
    return {
      tripId: id,
      tripNumber: r?.trip_number || String(id),
      date: r?.trip_date ?? list[0]?.trip_date ?? null,
      passengerName: (r?.passenger_id && passengerName.get(r.passenger_id)) || "—",
      pickup: r ? addressLine(r.pick_up_address) : "—",
      dropoff: r ? addressLine(r.drop_off_address) : "—",
      miles: computed ? sum(list, (i) => i.distance_billed) : r ? billableMiles(r.mileage) : 0,
      base: sum(list, (i) => i.base_amount),
      distance: sum(list, (i) => i.distance_amount),
      extras: sum(
        list,
        (i) =>
          toAmount(i.time_amount) +
          toAmount(i.wait_amount) +
          toAmount(i.delay_amount) +
          toAmount(i.surcharge_amount) +
          toAmount(i.deadhead_amount)
      ),
      adjustments: sum(list, (i) => i.adjustment_amount),
      deductions: sum(list, (i) => i.deduction_amount),
      gross: sum(list, (i) => i.gross_amount),
      net: sum(list, (i) => i.net_amount),
      paid: sum(list, (i) => (i.is_paid ? (i.paid_amount ?? i.net_amount) : 0)),
      isPaid: computed && list.every((i) => i.is_paid),
      computed,
      ...(r ? serviceRecord(r, checks.sigs.get(id)) : { legs: [], verified: false }),
    }
  })
  for (const it of orphanItems) {
    pay.push({
      tripId: 0,
      tripNumber: "Adjustment",
      date: it.trip_date,
      passengerName: "—",
      pickup: "—",
      dropoff: "—",
      miles: toAmount(it.distance_billed),
      base: toAmount(it.base_amount),
      distance: toAmount(it.distance_amount),
      extras: toAmount(it.surcharge_amount),
      adjustments: toAmount(it.adjustment_amount),
      deductions: toAmount(it.deduction_amount),
      gross: toAmount(it.gross_amount),
      net: toAmount(it.net_amount),
      paid: it.is_paid ? toAmount(it.paid_amount ?? it.net_amount) : 0,
      isPaid: Boolean(it.is_paid),
      computed: true,
      legs: [],
      verified: false,
    })
  }
  pay.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.tripId - b.tripId)

  return {
    kind,
    party,
    pay,
    currency: items?.find((i) => i.currency)?.currency ?? "INR",
    issuer: issuerDetails(rules),
    drivers: checks.drivers,
    timeZone,
    signatureImages: checks.signatureImages,
  }
}

async function getParty(orgId: number, kind: BillKind, id: number, options: Options): Promise<BillParty | null> {
  const supabase = await createClient()

  if (kind === "source") {
    const { data } = await supabase
      .from("funding_sources")
      .select("id, name, org_name, contact_person, contact_number, email")
      .eq("org_id", orgId)
      .eq("id", id)
      .maybeSingle()
    if (!data) return null
    return {
      id: data.id,
      name: data.name?.trim() || `Source #${data.id}`,
      details: [
        ...detail("Organization", data.org_name),
        ...detail("Attn", data.contact_person),
        ...detail("Phone", data.contact_number),
        ...detail("Email", data.email),
      ],
    }
  }

  if (kind === "passenger") {
    const { data } = await supabase
      .from("passengers")
      .select("id, uuid, client_code, dob, home_address, home_address_2, county")
      .eq("org_id", orgId)
      .eq("id", id)
      .maybeSingle()
    if (!data) return null
    const { data: user } = data.uuid
      ? await supabase.from("users").select("mobile, email").eq("uuid", data.uuid).maybeSingle()
      : { data: null }
    return {
      id: data.id,
      name: options.passengers.find((p) => p.id === id)?.name ?? `Passenger #${id}`,
      details: [
        ...detail("Client code", data.client_code),
        ...detail("Address", [data.home_address, data.home_address_2].filter(Boolean).join(", ")),
        ...detail("County", data.county),
        ...detail("Date of birth", data.dob),
        ...detail("Phone", user?.mobile),
        ...detail("Email", user?.email),
      ],
    }
  }

  const { data } = await supabase
    .from("drivers")
    .select("id, uuid, address, license_no, license_class")
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle()
  if (!data) return null
  const [{ data: user }, { data: vehicles }] = await Promise.all([
    data.uuid
      ? supabase.from("users").select("mobile, email").eq("uuid", data.uuid).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("vehicles").select("name, license_plate").eq("org_id", orgId).eq("driver_id", id),
  ])
  const license = [data.license_no, data.license_class && `class ${data.license_class}`].filter(Boolean).join(", ")
  return {
    id: data.id,
    name: options.drivers.find((d) => d.id === id)?.name ?? `Driver #${id}`,
    details: [
      ...detail("Address", data.address),
      ...detail("Phone", user?.mobile),
      ...detail("Email", user?.email),
      ...detail("License", license),
      ...detail(
        "Vehicle",
        (vehicles ?? []).map((v) => [v.name, v.license_plate].filter(Boolean).join(" · ")).filter(Boolean).join("; ")
      ),
    ],
  }
}
