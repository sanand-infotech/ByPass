"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"

export type ActionResult = { ok: true } | { ok: false; error: string }

export type ImportTripsResult = {
  ok: true
  count: number
} | { ok: false; error: string }

/** Ported from ImportTripsController and ImportPassengersController
 * in the Flutter app (lib/controller/import_data/).
 */

export type ImportTrip = {
  tripNumber: string
  name: string
  street: string
  city: string
  state: string
  zipcode: string
  memberPhone: string
  dropStreet: string
  dropCity: string
  dropState: string
  dropZipcode: string
  destinationName: string
  destinationPhone: string
  tripDate: string // ISO date
  pickupTime?: { hour: number; minute: number } | null
  appointmentTime?: { hour: number; minute: number } | null
  wheelchair: boolean
}

function getBaseTripKey(tripNumber: string) {
  if (!tripNumber) return ""
  return tripNumber.replace(/[ABCTTRRabcttrr]$/, "")
}

function getTripSuffix(tripNumber: string) {
  if (!tripNumber) return "A"
  return tripNumber.slice(-1).toUpperCase()
}

function formatLegTime(t: { hour: number; minute: number } | null | undefined): string | null {
  if (!t) return null
  return `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`
}

export async function importTrips({
  trips,
  orgId,
}: {
  trips: ImportTrip[]
  orgId: number
}): Promise<ImportTripsResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "No organisation." }
  if (!canEdit(user, "dispatch")) return { ok: false, error: "You don't have permission to import trips." }

  const supabase = await createClient()

  // Step 1: gather passenger phone numbers from imports
  const phones = [...new Set(trips.map((t) => t.memberPhone))]

  // Step 2: find existing passengers by phone
  type ExistingPassenger = {
    id: number
    mobile: string
    uuid: string | null
    passengers: Array<{ id: number }> | null
  }
  const { data: existingPassengers } = (await supabase
    .from("users")
    .select("id, mobile, uuid, passengers(id)")
    .filter("mobile", "in", phones)
    .eq("user_type", "passenger")
    .eq("org_id", orgId)) as { data: ExistingPassenger[] | null; error: unknown }

  const existingByPhone = new Map<string, ExistingPassenger>()
  ;(existingPassengers ?? []).forEach((p) => {
    existingByPhone.set(p.mobile, p)
  })

  // Step 3: insert passengers not yet in the database
  const newPassengers = trips
    .filter((t) => !existingByPhone.has(t.memberPhone))
    .map((t) => ({
      name: t.name,
      org_id: orgId,
      mobile: t.memberPhone,
      user_type: "passenger",
      address: {
        street: t.street,
        city: t.city,
        state: t.state,
        zipcode: t.zipcode,
      },
    }))

  if (newPassengers.length > 0) {
    const { data: inserted } = (await supabase
      .from("users")
      .insert(newPassengers as never)
      .select("id, mobile, uuid")) as {
      data: Array<{ id: number; mobile: string; uuid: string | null }> | null
      error: unknown
    }

    ;(inserted ?? []).forEach((p) => {
      existingByPhone.set(p.mobile, { ...p, passengers: [{ id: p.id }] })
    })
  }

  // Step 4: ensure passengers table rows exist
  for (const p of existingByPhone.values()) {
    const hasPassengerRow = p.passengers && p.passengers.length > 0
    if (!hasPassengerRow && p.uuid) {
      await supabase.from("passengers").insert({
        uuid: p.uuid,
        org_id: orgId,
        is_active: true,
      })
    }
  }

  // Step 5: check for duplicate trips
  const baseKeys = trips.map((t) => getBaseTripKey(t.tripNumber))
  const searchList = baseKeys.map((k) => `${orgId}_${k}`)
  const { data: existingTrips } = await supabase
    .from("trips")
    .select("unique_trip_number")
    .eq("org_id", orgId)
    .filter("unique_trip_number", "in", searchList) as { data: { unique_trip_number: string }[] | null; error: unknown }

  const existingUniqueNumbers = new Set((existingTrips ?? []).map((t) => t.unique_trip_number))

  // Step 6: group trips by base key and build insert rows
  const grouped = new Map<string, ImportTrip[]>()
  for (const t of trips) {
    const baseKey = getBaseTripKey(t.tripNumber)
    if (!grouped.has(baseKey)) grouped.set(baseKey, [])
    grouped.get(baseKey)!.push(t)
  }

  const rows: Array<Record<string, unknown>> = []
  for (const [baseKey, legs] of grouped.entries()) {
    let legA: ImportTrip | undefined
    let legB: ImportTrip | undefined

    for (const leg of legs) {
      const suffix = getTripSuffix(leg.tripNumber)
      if (suffix === "A" || suffix === "T") {
        legA ??= leg
      } else if (suffix === "B" || suffix === "R" || suffix === "C") {
        legB ??= leg
      }
    }

    if (!legA && legs.length > 0) legA = legs[0]
    const primary = legA!
    const isRound = legB != null

    const pickUpOtp = 1000 + Math.floor(Math.random() * 9000)
    const returnPickUpOtp = isRound ? 1000 + Math.floor(Math.random() * 9000) : null

    const uniqueTripNumber = `${orgId}_${baseKey}`
    if (existingUniqueNumbers.has(uniqueTripNumber)) continue

    const passengerMatch = existingByPhone.get(primary.memberPhone)
    const passengerId = passengerMatch?.passengers?.[0]?.id ?? null

    rows.push({
      charges_per_mile: 0,
      fixed_charges: 0,
      pickup_latlong: "0,0",
      drop_latlong: "0,0",
      pick_up_otp: pickUpOtp,
      return_pick_up_otp: returnPickUpOtp,
      passenger_id: passengerId,
      trip_number: baseKey,
      unique_trip_number: uniqueTripNumber,
      pick_up_address: {
        street: primary.street,
        state: primary.state,
        city: primary.city,
        zipcode: primary.zipcode,
      },
      drop_off_address: {
        street: primary.dropStreet,
        state: primary.dropState,
        city: primary.dropCity,
        zipcode: primary.dropZipcode,
      },
      return_pickup_comment: isRound && legB
        ? `${legB.street}, ${legB.city}, ${legB.state}, ${legB.zipcode}`
        : null,
      return_drop_off_comment: isRound && legB
        ? `${legB.dropStreet}, ${legB.dropCity}, ${legB.dropState}, ${legB.dropZipcode}`
        : null,
      destination_name: primary.destinationName,
      destination_phone: primary.destinationPhone,
      trip_date: primary.tripDate,
      appointment_date: primary.tripDate,
      return_trip_date: isRound ? primary.tripDate : null,
      return_appointment_date: isRound ? primary.tripDate : null,
      trip_time_only: formatLegTime(primary.pickupTime ?? null),
      appointment_time_only:
        formatLegTime(primary.appointmentTime ?? null) ?? formatLegTime(primary.pickupTime ?? null),
      return_trip_time_only: formatLegTime(legB?.pickupTime ?? null),
      return_appointment_time_only: formatLegTime(legB?.appointmentTime ?? null),
      trip_type: isRound ? "round" : "one",
      trip_way: "appt",
      trip_status: "pending",
      wheel_chair: primary.wheelchair,
      org_id: orgId,
    })
  }

  if (rows.length === 0) return { ok: true, count: 0 }

  const { error } = await supabase.from("trips").upsert(rows as never, {
    onConflict: "unique_trip_number",
  })

  if (error) return { ok: false, error: error.message }

  revalidatePath("/trips")
  return { ok: true, count: rows.length }
}
