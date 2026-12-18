import { z } from "zod"

import { distanceMeters, placeSchema } from "./rides.ts"

/**
 * Quick Ride rules for /api/v1/mobility/estimate, /requests and /pilot. Pure, so they can be unit tested. The
 * database functions (create_request, accept_offer, …) check state again under row locks. Parcels: Day 11.
 */

export const VEHICLE_TYPES = ["bike", "auto", "car"] as const
export type VehicleType = (typeof VEHICLE_TYPES)[number]

/** How long a price stays valid after an estimate. */
export const QUOTE_MINUTES = 5

export const estimateSchema = z
  .object({ pickup: placeSchema, drop: placeSchema })
  .refine((v) => distanceMeters(v.pickup, v.drop) >= 300, { message: "The pickup and the drop are too close.", path: ["drop"] })

export const requestSchema = z.object({
  quoteId: z.string().uuid("Check the price again."),
  vehicleType: z.enum(VEHICLE_TYPES, { message: "Choose a vehicle." }),
  paymentMethod: z.enum(["cash", "upi_qr"]).default("cash"),
})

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

/** Rough time for the nearest pilot to reach the pickup: road ≈ 1.4 × straight line, 20 km/h in town, +1 min. */
export function etaPickupMinutes(nearestMeters: number | null | undefined): number | null {
  if (nearestMeters === null || nearestMeters === undefined || !Number.isFinite(nearestMeters)) return null
  return Math.max(2, Math.ceil(((nearestMeters * 1.4) / 1000 / 20) * 60) + 1)
}

/** Request statuses in which a trip is still going on. */
export const ACTIVE_STATUSES = ["searching", "accepted", "arrived_pickup", "in_progress", "arrived_drop"] as const
export const ON_TRIP_STATUSES = ["accepted", "arrived_pickup", "in_progress", "arrived_drop"] as const
