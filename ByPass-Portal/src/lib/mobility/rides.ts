import { z } from "zod"

/**
 * Shared (scheduled) ride rules for /api/v1/mobility/rides and /bookings. Pure, so they can be unit tested.
 * The database functions (publish_ride, book_seats, …) check state, seats and prices again under a row lock.
 */

const lat = z.number().min(-90).max(90)
const lng = z.number().min(-180).max(180)
const placeName = z.string().trim().min(1, "Choose a place.").max(200)

export const placeSchema = z.object({ lat, lng, name: placeName })
export type Place = z.infer<typeof placeSchema>

/** Earliest departure: the database refuses anything sooner than 15 minutes ahead. */
export const MIN_LEAD_MINUTES = 15
/** Rides can be published up to 30 days ahead. */
export const MAX_AHEAD_DAYS = 30

function departAtField(now: () => Date) {
  return z
    .string()
    .datetime({ offset: true, message: "Choose a departure date and time." })
    .refine((v) => new Date(v).getTime() >= now().getTime() + MIN_LEAD_MINUTES * 60_000, {
      message: `Choose a departure at least ${MIN_LEAD_MINUTES} minutes from now.`,
    })
    .refine((v) => new Date(v).getTime() <= now().getTime() + MAX_AHEAD_DAYS * 86_400_000, {
      message: `Rides can be offered up to ${MAX_AHEAD_DAYS} days ahead.`,
    })
}

export function quoteSchema(now: () => Date = () => new Date()) {
  return z
    .object({ from: placeSchema, to: placeSchema, departAt: departAtField(now) })
    .refine((v) => distanceMeters(v.from, v.to) >= 1000, { message: "The start and the destination are too close.", path: ["to"] })
}

export function publishSchema(now: () => Date = () => new Date()) {
  return z.object({
    quoteId: z.string().uuid("Check the price again."),
    departAt: departAtField(now),
    seats: z.number().int().min(1, "Offer at least one seat.").max(8, "Up to 8 seats."),
    pricePerSeatPaise: z.number().int().min(1000, "The lowest price is ₹10 a seat."),
    notes: z.string().trim().max(300, "Keep the note under 300 characters.").optional(),
  })
}

export const bookSchema = z.object({
  seats: z.number().int().min(1, "Book at least one seat.").max(4, "Up to 4 seats per booking."),
  paymentMethod: z.enum(["cash", "upi_qr"]).default("cash"),
})

export const reasonSchema = z.object({ reason: z.string().trim().min(3, "Add a short reason.").max(300) })
export const optionalReasonSchema = z.object({ reason: z.string().trim().max(300).optional() })
export const pickupSchema = z.object({ otp: z.string().regex(/^\d{4}$/, "Enter the passenger's 4-digit code.") })

export type SearchQuery = { from: { lat: number; lng: number }; to: { lat: number; lng: number }; date: string; seats: number }

/** ?fromLat&fromLng&toLat&toLng&date=YYYY-MM-DD&seats — or a message saying what's wrong. */
export function parseSearch(sp: URLSearchParams): SearchQuery | { error: string } {
  const n = (k: string) => {
    const raw = sp.get(k)
    return raw === null || raw.trim() === "" ? NaN : Number(raw)
  }
  const [fromLat, fromLng, toLat, toLng] = [n("fromLat"), n("fromLng"), n("toLat"), n("toLng")]
  if (![fromLat, toLat].every((v) => Number.isFinite(v) && Math.abs(v) <= 90)) return { error: "Choose where you're leaving from and going to." }
  if (![fromLng, toLng].every((v) => Number.isFinite(v) && Math.abs(v) <= 180)) return { error: "Choose where you're leaving from and going to." }
  const date = sp.get("date") ?? ""
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { error: "Choose a travel date." }
  const seats = sp.get("seats") ? Number(sp.get("seats")) : 1
  if (!Number.isInteger(seats) || seats < 1 || seats > 4) return { error: "Choose 1 to 4 seats." }
  return { from: { lat: fromLat, lng: fromLng }, to: { lat: toLat, lng: toLng }, date, seats }
}

/**
 * Seat price limits (design section 8): cap = max per km × route km; suggested = 80% of the cap, to the
 * nearest ₹10. Both at least ₹10, and the suggestion never above the cap.
 */
export function sharedPrice(routeKm: number, maxPerKmPaise: number): { capPaise: number; suggestedPaise: number } {
  const capPaise = Math.max(1000, Math.floor(routeKm * maxPerKmPaise))
  const suggested = Math.round((capPaise * 0.8) / 1000) * 1000
  return { capPaise, suggestedPaise: Math.min(capPaise, Math.max(1000, suggested)) }
}

/** Great-circle distance in metres. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** A point as the EWKT PostgREST accepts for a geography column. */
export const toEwkt = (p: { lat: number; lng: number }) => `SRID=4326;POINT(${p.lng} ${p.lat})`

/** "Fri 19 Dec, 9:30 am" in India time, for emails. */
export function indiaDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso))
}

/** 13250 → "₹132.50", 13200 → "₹132". */
export function rupees(paise: number): string {
  const r = paise / 100
  return `₹${r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}`
}

export const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "Someone"
