import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { sendRideEmail, type RideEmail } from "@/lib/email/send-ride-email"
import { firstName, indiaDateTime, rupees } from "@/lib/mobility/rides"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Emails for shared rides. Called from after() so the app's response never waits for SMTP, and a mail
 * failure never undoes a booking. Recipients' addresses are read with the service role on the server only.
 * Without SMTP settings (local development) nothing is sent.
 */

export type RideEvent =
  | { kind: "booked"; bookingId: number }
  | { kind: "booking_cancelled"; bookingId: number; by: "passenger" | "pilot"; reason: string | null }
  | { kind: "ride_cancelled"; rideId: number; passengerIds: string[]; reason: string }

const smtpReady = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USERNAME && process.env.SMTP_PASSWORD && process.env.SMTP_FROM_EMAIL)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, "mobility", any>

async function context(db: Db, rideId: number) {
  const { data: ride } = await db
    .from("scheduled_rides")
    .select("id, pilot_id, vehicle_id, from_name, to_name, depart_at, price_per_seat_paise")
    .eq("id", rideId)
    .single()
  if (!ride) return null
  const { data: vehicle } = await db.from("pilot_vehicles").select("make, model, colour, registration").eq("id", ride.vehicle_id).single()
  return { ride, vehicle }
}

async function accounts(db: Db, ids: string[]) {
  const { data } = await db.from("accounts").select("id, name, email").in("id", ids)
  return new Map((data ?? []).map((a) => [a.id as string, { name: a.name as string, email: a.email as string | null }]))
}

export async function notifyRide(event: RideEvent): Promise<void> {
  if (!smtpReady()) return
  const admin = createAdminClient()
  if (!admin) return
  const db = (admin as unknown as SupabaseClient).schema("mobility") as unknown as Db
  const mails: RideEmail[] = []

  try {
    if (event.kind === "booked" || event.kind === "booking_cancelled") {
      const { data: b } = await db.from("ride_bookings").select("id, ride_id, passenger_id, seats, fare_paise, payment_method").eq("id", event.bookingId).single()
      if (!b) return
      const c = await context(db, b.ride_id)
      if (!c) return
      const people = await accounts(db, [b.passenger_id, c.ride.pilot_id])
      const passenger = people.get(b.passenger_id)
      const pilot = people.get(c.ride.pilot_id)
      const trip: [string, string][] = [
        ["From", c.ride.from_name],
        ["To", c.ride.to_name],
        ["Leaves", indiaDateTime(c.ride.depart_at)],
        ["Seats", String(b.seats)],
      ]
      const vehicle = c.vehicle ? `${c.vehicle.make} ${c.vehicle.model}, ${c.vehicle.colour}, ${c.vehicle.registration}` : null

      if (event.kind === "booked") {
        if (passenger?.email) {
          mails.push({
            to: passenger.email,
            name: firstName(passenger.name),
            subject: `Seat booked: ${c.ride.from_name} to ${c.ride.to_name}`,
            heading: "Your seat is booked",
            intro: `${firstName(pilot?.name)} is expecting you.`,
            details: [...trip, ["Fare", `${rupees(b.fare_paise)} (${b.payment_method === "upi_qr" ? "UPI" : "cash"}, paid to the pilot)`], ...(vehicle ? [["Vehicle", vehicle] as [string, string]] : [])],
            footer: "Your pickup code is in the ByPass app. Show it to the pilot when you get in.",
          })
        }
        if (pilot?.email) {
          mails.push({
            to: pilot.email,
            name: firstName(pilot.name),
            subject: `New booking: ${b.seats} ${b.seats === 1 ? "seat" : "seats"} on your ride to ${c.ride.to_name}`,
            heading: "You have a new booking",
            intro: `${firstName(passenger?.name)} booked ${b.seats === 1 ? "a seat" : `${b.seats} seats`} on your ride.`,
            details: [...trip, ["Fare", rupees(b.fare_paise)]],
            footer: "Ask for their 4-digit code at pickup.",
          })
        }
      } else {
        const toPilot = event.by === "passenger"
        const who = toPilot ? pilot : passenger
        if (who?.email) {
          mails.push({
            to: who.email,
            name: firstName(who.name),
            subject: toPilot ? `Booking cancelled on your ride to ${c.ride.to_name}` : `Your booking to ${c.ride.to_name} was cancelled`,
            heading: "A booking was cancelled",
            intro: toPilot
              ? `${firstName(passenger?.name)} cancelled their booking. The seats are open again.`
              : `The pilot cancelled your booking${event.reason ? `: "${event.reason}"` : "."}`,
            details: trip,
            footer: toPilot ? "Open the ByPass app to see your ride." : "You can search for another ride in the ByPass app.",
          })
        }
      }
    } else {
      const c = await context(db, event.rideId)
      if (!c || !event.passengerIds.length) return
      const people = await accounts(db, event.passengerIds)
      for (const id of event.passengerIds) {
        const p = people.get(id)
        if (!p?.email) continue
        mails.push({
          to: p.email,
          name: firstName(p.name),
          subject: `Ride cancelled: ${c.ride.from_name} to ${c.ride.to_name}`,
          heading: "Your ride was cancelled",
          intro: `The pilot cancelled this ride: "${event.reason}". Your booking is cancelled and nothing is owed.`,
          details: [["From", c.ride.from_name], ["To", c.ride.to_name], ["Was leaving", indiaDateTime(c.ride.depart_at)]],
          footer: "You can search for another ride in the ByPass app.",
        })
      }
    }

    for (const mail of mails) {
      await sendRideEmail(mail).catch((e) => console.error("[rides] email failed", event.kind, e instanceof Error ? e.message : e))
    }
  } catch (e) {
    console.error("[rides] notify failed", event.kind, e instanceof Error ? e.message : e)
  }
}
