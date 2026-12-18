import { z } from "zod"

import { missingDocuments, VEHICLE_TYPES, type DocumentRow, DOCUMENT_LABELS } from "../mobility/pilot.ts"

/**
 * Input rules for the Super Admin mobility routes (/api/v1/platform/mobility/*). Pure, so they can be unit tested.
 * Money is in paise (integers), as everywhere in the mobility API.
 */

export const VERIFICATIONS = ["draft", "submitted", "approved", "rejected"] as const
export type Verification = (typeof VERIFICATIONS)[number]

export const SERVICES = ["ride", "parcel", "shared"] as const

/** ?verification=submitted|approved|rejected|draft|all (default: submitted, the review queue). */
export function parseVerification(raw: string | null): Verification | null {
  if (raw === "all") return null
  return VERIFICATIONS.includes(raw as Verification) ? (raw as Verification) : "submitted"
}

export type AccountFilters = { role?: "pilot" | "passenger"; status?: "active" | "suspended"; q?: string }

export function parseAccountFilters(sp: URLSearchParams): AccountFilters {
  const role = sp.get("role")
  const status = sp.get("status")
  // Search text goes into a PostgREST or() filter: keep letters, digits, spaces and @ . + - only.
  const q = (sp.get("q") ?? "").replace(/[^\p{L}\p{N}\s@.+-]/gu, "").trim().slice(0, 60)
  return {
    role: role === "pilot" || role === "passenger" ? role : undefined,
    status: status === "active" || status === "suspended" ? status : undefined,
    q: q || undefined,
  }
}

const reason = z.string().trim().min(3, "Add a reason the person will understand.").max(500, "Keep the reason under 500 characters.")

export const rejectPilotSchema = z.object({ reason })

export const documentReviewSchema = z
  .object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() })
  .refine((v) => v.status === "approved" || (v.note?.length ?? 0) >= 3, {
    message: "Say what's wrong with the document, so the pilot can fix it.",
    path: ["note"],
  })

export const suspendSchema = z.object({ role: z.enum(["pilot", "passenger"]).optional(), reason })
export const restoreSchema = z.object({ role: z.enum(["pilot", "passenger"]).optional() })

/** A restored role goes back to what it would be without the suspension: a pilot is active only once approved. */
export function restoredRoleStatus(role: "pilot" | "passenger", verification: Verification | null): "active" | "pending" {
  return role === "passenger" || verification === "approved" ? "active" : "pending"
}

/**
 * Why an application can't be approved yet, or null. Every document must be there and none rejected:
 * reject the application instead, so the pilot is told what to fix.
 */
export function approvalBlocker(docs: DocumentRow[], activeVehicleId: number | null, hasLicence: boolean): string | null {
  if (!hasLicence || activeVehicleId === null) return "The licence or vehicle details are missing."
  const missing = missingDocuments(docs, activeVehicleId)
  if (missing.length) {
    return `Missing or rejected: ${missing.map((k) => DOCUMENT_LABELS[k]).join(", ")}. Reject the application so the pilot can fix it.`
  }
  return null
}

const paise = z.number().int("Use whole paise.").min(0, "Amounts can't be negative.").max(10_000_00, "That's over ₹10,000.")

export const fareRuleSchema = z
  .object({
    cityId: z.number().int().positive(),
    vehicleType: z.enum(VEHICLE_TYPES),
    service: z.enum(SERVICES),
    basePaise: paise,
    perKmPaise: paise,
    perMinPaise: paise,
    minimumPaise: paise,
    freeWaitMin: z.number().int().min(0).max(60),
    waitPerMinPaise: paise,
    parcelMediumPaise: paise.default(0),
    parcelLargePaise: paise.default(0),
    parcelMaxKg: z.number().positive().max(999).nullable().default(null),
    sharedMaxPerKmPaise: z.number().int().positive().max(10_000_00).nullable().default(null),
    commissionPct: z.number().min(0, "Commission is 0 to 100%.").max(100, "Commission is 0 to 100%."),
  })
  .refine((r) => r.service !== "parcel" || r.parcelMaxKg !== null, {
    message: "Parcels need a maximum weight.",
    path: ["parcelMaxKg"],
  })
  .refine((r) => r.service !== "shared" || r.sharedMaxPerKmPaise !== null, {
    message: "Shared rides need a maximum price per km.",
    path: ["sharedMaxPerKmPaise"],
  })
  .refine((r) => r.service !== "shared" || r.vehicleType !== "bike", {
    message: "Shared rides need room for more than one passenger.",
    path: ["vehicleType"],
  })
export type FareRuleInput = z.infer<typeof fareRuleSchema>

/** An account id from the path (a Supabase Auth user id), or null. */
export function uuidParam(raw: string): string | null {
  const v = raw.toLowerCase()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v) ? v : null
}
