import { z } from "zod"

import { distanceMeters, placeSchema } from "./rides.ts"
import { normalizeIndianMobile } from "./rules.ts"

/**
 * Quick Ride rules for /api/v1/mobility/estimate, /requests and /pilot. Pure, so they can be unit tested. The
 * database functions (create_request, accept_offer, …) check state again under row locks. Parcels: Day 11.
 */

export const VEHICLE_TYPES = ["bike", "auto", "car"] as const
export type VehicleType = (typeof VEHICLE_TYPES)[number]

/** How long a price stays valid after an estimate. */
export const QUOTE_MINUTES = 5

export const PARCEL_SIZES = ["small", "medium", "large"] as const
export type ParcelSize = (typeof PARCEL_SIZES)[number]

/** Size and weight decide which vehicles can carry a parcel and its price. Kept on the quote, so they can't change. */
export const parcelSpecSchema = z.object({
  size: z.enum(PARCEL_SIZES, { message: "Choose the parcel size." }),
  weightKg: z.number({ message: "Enter the weight." }).positive("Enter the weight.").max(50, "Parcels can weigh up to 50 kg."),
})

export const estimateSchema = z
  .object({ pickup: placeSchema, drop: placeSchema, kind: z.enum(["ride", "parcel"]).default("ride"), parcel: parcelSpecSchema.optional() })
  .refine((v) => distanceMeters(v.pickup, v.drop) >= 300, { message: "The pickup and the drop are too close.", path: ["drop"] })
  .refine((v) => v.kind === "ride" || v.parcel !== undefined, { message: "Add the parcel size and weight.", path: ["parcel"] })

/** Who receives a parcel. The receiver gets the delivery code from the sender (with the tracking link). */
export const receiverSchema = z.object({
  receiverName: z.string().trim().min(1, "Enter the receiver's name.").max(120, "Name is too long."),
  receiverPhone: z.string().trim().transform((v, ctx) => {
    const m = normalizeIndianMobile(v)
    if (!m) ctx.addIssue({ code: "custom", message: "Enter the receiver's 10-digit Indian mobile number." })
    return m ?? ""
  }),
  receiverEmail: z.string().trim().email("Check the receiver's email.").max(254).optional().or(z.literal("").transform(() => undefined)),
  contents: z.string().trim().min(1, "Say what's in the parcel.").max(200, "Keep it under 200 characters."),
  notes: z.string().trim().max(300, "Keep the note under 300 characters.").optional(),
})

export const requestSchema = z.object({
  quoteId: z.string().uuid("Check the price again."),
  vehicleType: z.enum(VEHICLE_TYPES, { message: "Choose a vehicle." }),
  paymentMethod: z.enum(["cash", "upi_qr"]).default("cash"),
  parcel: receiverSchema.optional(),
})

/** Pickup and delivery photos for parcels. */
export const mediaSchema = z.object({
  kind: z.enum(["pickup_photo", "delivery_photo"]),
  contentType: z.enum(["image/jpeg", "image/png"]).default("image/jpeg"),
})

/** A trip photo path must be one the portal signed for this request. */
export function tripPhotoPath(requestId: number, kind: "pickup_photo" | "delivery_photo", contentType: string, random: string): string {
  return `requests/${requestId}/${kind === "pickup_photo" ? "pickup" : "delivery"}-${random}.${contentType === "image/png" ? "png" : "jpg"}`
}

export function isTripPhotoPath(requestId: number, path: string | undefined | null): boolean {
  return !!path && new RegExp(`^requests/${requestId}/(pickup|delivery)-[0-9a-f]{24}\\.(jpg|png)$`).test(path)
}

export const startSchema = z.object({
  otp: z.string().regex(/^\d{4}$/, "Enter the 4-digit code."),
  photoPath: z.string().max(200).optional(),
})

export const completeSchema = z.object({
  otp: z.string().regex(/^\d{4}$/, "Enter the receiver's 4-digit code.").optional(),
  photoPath: z.string().max(200).optional(),
})

export const QUICK_REPLIES = ["I'm here", "On my way", "Coming in 2 minutes", "Where are you?", "Please wait", "OK"] as const

export const messageSchema = z
  .object({
    kind: z.enum(["text", "quick_reply", "location"]).default("text"),
    body: z.string().trim().max(1000, "Keep the message under 1000 characters.").optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((m) => (m.kind === "location" ? m.lat !== undefined && m.lng !== undefined : !!m.body), { message: "Write a message." })
  .refine((m) => m.kind !== "quick_reply" || (QUICK_REPLIES as readonly string[]).includes(m.body ?? ""), { message: "Choose a quick reply." })

export const rejectSchema = z.object({ reason: z.string().trim().max(300).optional() })
export const codeSchema = z.object({ otp: z.string().regex(/^\d{4}$/, "Enter the 4-digit code.") })

export const availabilitySchema = z
  .object({
    online: z.boolean().optional(),
    quickRide: z.boolean().optional(),
    parcels: z.boolean().optional(),
  })
  .refine((v) => v.online !== undefined || v.quickRide !== undefined || v.parcels !== undefined, { message: "Nothing to change." })

export const pushTokenSchema = z.object({
  token: z.string().trim().min(20, "This device token isn't valid.").max(4096, "This device token isn't valid."),
  platform: z.enum(["android", "ios"]),
})

export type FareRule = {
  id: number
  vehicle_type: VehicleType
  base_paise: number
  per_km_paise: number
  per_min_paise: number
  minimum_paise: number
}

/**
 * Design section 8: base + per km × km + per min × traffic minutes, at least the minimum, rounded up to the next
 * whole rupee. The fare shown is the fare charged.
 */
export function quickFare(rule: Pick<FareRule, "base_paise" | "per_km_paise" | "per_min_paise" | "minimum_paise">, km: number, minutes: number): number {
  const trip = rule.base_paise + rule.per_km_paise * km + rule.per_min_paise * minutes
  const fare = Math.max(rule.minimum_paise, trip)
  return Math.ceil(fare / 100 - 1e-9) * 100
}

/** Parcel fare: the ride fare for the route, plus the size surcharge of the rule, rounded up to the rupee. */
export function parcelFare(
  rule: Pick<FareRule, "base_paise" | "per_km_paise" | "per_min_paise" | "minimum_paise"> & { parcel_medium_paise: number | null; parcel_large_paise: number | null },
  km: number,
  minutes: number,
  size: ParcelSize,
): number {
  const surcharge = size === "large" ? (rule.parcel_large_paise ?? 0) : size === "medium" ? (rule.parcel_medium_paise ?? 0) : 0
  return quickFare(rule, km, minutes) + Math.ceil(surcharge / 100) * 100
}

/** Rough time for the nearest pilot to reach the pickup: road ≈ 1.4 × straight line, 20 km/h in town, +1 min. */
export function etaPickupMinutes(nearestMeters: number | null | undefined): number | null {
  if (nearestMeters === null || nearestMeters === undefined || !Number.isFinite(nearestMeters)) return null
  return Math.max(2, Math.ceil(((nearestMeters * 1.4) / 1000 / 20) * 60) + 1)
}

/** Request statuses in which a trip is still going on. */
export const ACTIVE_STATUSES = ["searching", "accepted", "arrived_pickup", "in_progress", "arrived_drop"] as const
export const ON_TRIP_STATUSES = ["accepted", "arrived_pickup", "in_progress", "arrived_drop"] as const
