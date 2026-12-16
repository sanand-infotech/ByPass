"use server"

import { revalidatePath } from "next/cache"

import { getCurrentUserResult } from "@/lib/auth/current-user"
import { canControlDispatch, canControlPassengers, canEdit } from "@/lib/auth/permissions"
import { hasMapServiceCredentials, olaGeocode } from "@/lib/ola-maps/client"
import type { Json } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"
import { recordTripEvents } from "@/lib/trips/events"
import { chargeColumns, sumTripLegs, withCustomerMiles } from "@/lib/trips/trip-money"
import { describeDbError } from "@/lib/api/db-errors"

export type ImportPassengerInput = {
  name: string
  phone: string
  street: string
  city: string
  state: string
  zipcode: string
  email?: string
  dob?: string
}

export type ImportTripInput = {
  tripNumber: string
  tripDate: string
  name: string
  memberPhone: string
  street: string
  city: string
  state: string
  zipcode: string
  dropStreet: string
  dropCity: string
  dropState: string
  dropZipcode: string
  pickupTime?: string
  appointmentTime?: string
  destinationName?: string
  destinationPhone?: string
  /** The leg's price from the broker sheet (MTM "Trip Cost"). Office-only: used only for people who can change billing. */
  tripCost?: string
  /** The leg's miles (MTM "Trip Mileage" / "Mileage"). Same rule. */
  tripMiles?: string
}

function getBaseTripKey(tripNumber: string): string {
  return tripNumber.trim().replace(/[ABTRC]$/i, "")
}

function getTripSuffix(tripNumber: string): string {
  const m = tripNumber.trim().match(/([ABTRC])$/i)
  return m ? m[1].toUpperCase() : ""
}

function normalizeTime(value: string | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i)
  if (!match) return null
  let hour = Number(match[1])
  const minute = Number(match[2])
  const ampm = match[3]?.toUpperCase()
  if (ampm === "PM" && hour < 12) hour += 12
  if (ampm === "AM" && hour === 12) hour = 0
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`
}

async function ensurePassengers(
  orgId: number,
  rows: ImportPassengerInput[]
): Promise<{ ok: true; createdCount: number; passengerIdByPhone: Map<string, number> } | { ok: false; error: string }> {
  const supabase = await createClient()
  const phones = [...new Set(rows.map((r) => r.phone.trim()).filter(Boolean))]
  const passengerIdByPhone = new Map<string, number>()

  if (phones.length === 0) {
    return { ok: true, createdCount: 0, passengerIdByPhone }
  }

  const { data: existingUsers, error: userErr } = await supabase
    .from("users")
    .select("id, uuid, mobile")
    .eq("org_id", orgId)
    .eq("user_type", "passenger")
    .in("mobile", phones)

  if (userErr) return { ok: false, error: describeDbError(userErr).message }

  const uuidByPhone = new Map<string, string>()
  for (const u of existingUsers ?? []) {
    if (u.mobile && u.uuid) uuidByPhone.set(u.mobile, u.uuid)
  }

  const missingUsers = rows.filter((r) => r.phone.trim() && !uuidByPhone.has(r.phone.trim()))
  const dedupedMissing = new Map<string, ImportPassengerInput>()
  for (const r of missingUsers) {
    dedupedMissing.set(r.phone.trim(), r)
  }

  let createdCount = 0
  if (dedupedMissing.size > 0) {
    const toInsertUsers = [...dedupedMissing.values()].map((p) => {
      const uuid = crypto.randomUUID()
      uuidByPhone.set(p.phone.trim(), uuid)
      return {
        uuid,
        org_id: orgId,
        user_type: "passenger" as const,
        name: p.name.trim() || "Passenger",
        mobile: p.phone.trim(),
        email: p.email?.trim() || null,
        is_active: true,
        address: {
          street: p.street.trim(),
          city: p.city.trim(),
          state: p.state.trim(),
          zipcode: p.zipcode.trim(),
        } as Json,
      }
    })

    const { error: insUserErr } = await supabase.from("users").insert(toInsertUsers)
    if (insUserErr) return { ok: false, error: describeDbError(insUserErr).message }
    createdCount = toInsertUsers.length
  }

  const allUuids = [...new Set([...uuidByPhone.values()])]
  const { data: existingPassengers, error: passErr } = await supabase
    .from("passengers")
    .select("id, uuid")
    .eq("org_id", orgId)
    .in("uuid", allUuids)

  if (passErr) return { ok: false, error: describeDbError(passErr).message }

  const passIdByUuid = new Map<string, number>()
  for (const p of existingPassengers ?? []) {
    if (p.uuid) passIdByUuid.set(p.uuid, p.id)
  }

  const missingPassengerRows = [...uuidByPhone.entries()]
    .filter(([, uuid]) => !passIdByUuid.has(uuid))
    .map(([phone, uuid]) => {
      const src = dedupedMissing.get(phone)
      return {
        uuid,
        org_id: orgId,
        is_active: true,
        dob: src?.dob || null,
      }
    })

  if (missingPassengerRows.length > 0) {
    const { data: insertedPassengers, error: insPassErr } = await supabase
      .from("passengers")
      .insert(missingPassengerRows)
      .select("id, uuid")
    if (insPassErr) return { ok: false, error: describeDbError(insPassErr).message }
    for (const p of insertedPassengers ?? []) {
      if (p.uuid) passIdByUuid.set(p.uuid, p.id)
    }
  }

  for (const [phone, uuid] of uuidByPhone.entries()) {
    const pid = passIdByUuid.get(uuid)
    if (pid) passengerIdByPhone.set(phone, pid)
  }

  return { ok: true, createdCount, passengerIdByPhone }
}

export async function importPassengersAction(
  rows: ImportPassengerInput[]
): Promise<{ ok: true; imported: number } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) {
    return { ok: false, error: "Not authorized" }
  }
  if (!canControlPassengers(auth.user)) {
    return { ok: false, error: "You don't have permission to import passengers." }
  }
  if (rows.length === 0) return { ok: false, error: "No passenger rows to import." }

  const res = await ensurePassengers(auth.user.orgId, rows)
  if (!res.ok) return res

  revalidatePath("/passengers")
  return { ok: true, imported: res.createdCount }
}

export async function importTripsAction(
  rows: ImportTripInput[],
  options: { geocodeWithOlaMaps: boolean }
): Promise<{ ok: true; inserted: number; skippedDuplicates: number } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId) {
    return { ok: false, error: "Not authorized" }
  }
  if (!canControlDispatch(auth.user)) {
    return { ok: false, error: "You don't have permission to import trips." }
  }
  if (rows.length === 0) return { ok: false, error: "No trip rows to import." }

  const orgId = auth.user.orgId
  // What the broker pays and the trip's miles are office-only: taken from the sheet only for people who
  // may change billing, and ignored (as before this column existed) for everyone else.
  const withRevenue = canEdit(auth.user, "billing")
  const passengerSync = await ensurePassengers(
    orgId,
    rows.map((r) => ({
      name: r.name,
      phone: r.memberPhone,
      street: r.street,
      city: r.city,
      state: r.state,
      zipcode: r.zipcode,
    }))
  )
  if (!passengerSync.ok) return passengerSync

  const grouped = new Map<string, ImportTripInput[]>()
  for (const r of rows) {
    const baseKey = getBaseTripKey(r.tripNumber)
    if (!baseKey) continue
    const list = grouped.get(baseKey) ?? []
    list.push(r)
    grouped.set(baseKey, list)
  }

  const supabase = await createClient()
  const uniqueKeys = [...grouped.keys()].map((k) => `${orgId}_${k}`)
  const { data: existingTrips } = uniqueKeys.length
    ? await supabase
        .from("trips")
        .select("unique_trip_number")
        .eq("org_id", orgId)
        .in("unique_trip_number", uniqueKeys)
    : { data: [] }

  const existingSet = new Set(
    (existingTrips ?? []).map((t) => t.unique_trip_number).filter((v): v is string => !!v)
  )

  const canGeocode = options.geocodeWithOlaMaps && hasMapServiceCredentials()
  const geocodeCache = new Map<string, string>()

  async function resolveLatLng(street: string, city: string, state: string, zip: string) {
    const query = [street, city, state, zip].filter(Boolean).join(", ").trim()
    if (!canGeocode || !query) return "0,0"
    const cached = geocodeCache.get(query)
    if (cached) return cached
    try {
      const results = await olaGeocode(query)
      if (results[0]) {
        const val = `${results[0].lat},${results[0].lon}`
        geocodeCache.set(query, val)
        return val
      }
    } catch {
      // Fall back to 0,0 when geocoding fails for a row.
    }
    geocodeCache.set(query, "0,0")
    return "0,0"
  }

  const inserts: Array<Record<string, unknown>> = []
  let skippedDuplicates = 0

  for (const [baseKey, legs] of grouped.entries()) {
    const uniqueKey = `${orgId}_${baseKey}`
    if (existingSet.has(uniqueKey)) {
      skippedDuplicates += 1
      continue
    }

    let legA: ImportTripInput | undefined
    let legB: ImportTripInput | undefined
    for (const leg of legs) {
      const suffix = getTripSuffix(leg.tripNumber)
      if (suffix === "A" || suffix === "T") legA ??= leg
      else if (suffix === "B" || suffix === "R" || suffix === "C") legB ??= leg
    }
    legA ??= legs[0]
    const isRound = !!legB

    const pickupLatLng = await resolveLatLng(legA.street, legA.city, legA.state, legA.zipcode)
    const dropLatLng = await resolveLatLng(
      legA.dropStreet,
      legA.dropCity,
      legA.dropState,
      legA.dropZipcode
    )

    const aPickupTime = normalizeTime(legA.pickupTime)
    const aApptTime = normalizeTime(legA.appointmentTime) ?? aPickupTime
    const bPickupTime = legB ? normalizeTime(legB.pickupTime) : null
    const bApptTime = legB ? normalizeTime(legB.appointmentTime) ?? bPickupTime : null

    const otp = String(1000 + Math.floor(Math.random() * 9000))
    const returnOtp = isRound ? String(1000 + Math.floor(Math.random() * 9000)) : null

    // One trip is paid the sum of its legs (10042A + 10042B ...), and its miles are the legs' miles added
    // up, written on both legs as the whole trip's miles (see lib/trips/trip-money).
    const totals = withRevenue ? sumTripLegs(legs) : { cost: null, miles: null }
    const charges = totals.cost != null ? chargeColumns(totals.cost) : { fixed_charges: "0", charges_per_mile: "0" }

    inserts.push({
      org_id: orgId,
      passenger_id: passengerSync.passengerIdByPhone.get(legA.memberPhone.trim()) ?? null,
      trip_number: baseKey,
      unique_trip_number: uniqueKey,
      trip_type: isRound ? "round" : "one",
      trip_way: "appt",
      space_type: "amb",
      trip_status: "pending",
      charges_per_mile: charges.charges_per_mile,
      fixed_charges: charges.fixed_charges,
      // Always set (zeros without miles, like the column default): in a bulk insert a key missing from
      // some rows is written as NULL, not as the default.
      mileage: withCustomerMiles(null, totals.miles, isRound),
      pickup_latlong: pickupLatLng,
      drop_latlong: dropLatLng,
      pick_up_otp: otp,
      return_pick_up_otp: returnOtp,
      pick_up_address: {
        street: legA.street.trim(),
        city: legA.city.trim(),
        state: legA.state.trim(),
        zipcode: legA.zipcode.trim(),
      },
      drop_off_address: {
        street: legA.dropStreet.trim(),
        city: legA.dropCity.trim(),
        state: legA.dropState.trim(),
        zipcode: legA.dropZipcode.trim(),
      },
      return_pickup_comment: legB
        ? `${legB.street}, ${legB.city}, ${legB.state}, ${legB.zipcode}`
        : null,
      return_drop_off_comment: legB
        ? `${legB.dropStreet}, ${legB.dropCity}, ${legB.dropState}, ${legB.dropZipcode}`
        : null,
      destination_name: legA.destinationName?.trim() || null,
      destination_phone: legA.destinationPhone?.trim() || null,
      trip_date: legA.tripDate,
      appointment_date: legA.tripDate,
      return_trip_date: isRound ? legA.tripDate : null,
      return_appointment_date: isRound ? legA.tripDate : null,
      trip_time_only: aPickupTime,
      appointment_time_only: aApptTime,
      return_trip_time_only: bPickupTime,
      return_appointment_time_only: bApptTime,
    })
  }

  if (inserts.length > 0) {
    const { data: created, error } = await supabase.from("trips").insert(inserts as never).select("id")
    if (error) return { ok: false, error: describeDbError(error).message }
    await recordTripEvents(
      supabase,
      ((created ?? []) as { id: number }[]).map((t) => ({ orgId, tripId: t.id, action: "created" as const, userId: auth.user.id, actorName: auth.user.name, source: "import" as const }))
    )
  }

  revalidatePath("/trips")
  revalidatePath("/schedule")
  return { ok: true, inserted: inserts.length, skippedDuplicates }
}
