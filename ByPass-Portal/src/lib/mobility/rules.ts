import { z } from "zod"

/**
 * Input rules and error mapping for the mobility API (/api/v1/mobility/*): pilots and passengers.
 * Pure, so they can be unit tested. Design: docs/mobility-design.md, section 10.
 */

export const MOBILITY_ROLES = ["passenger", "pilot"] as const
export type MobilityRole = (typeof MOBILITY_ROLES)[number]

/** "98765 43210", "098765-43210", "+91 9876543210" → "+919876543210". Null if it isn't an Indian mobile. */
export function normalizeIndianMobile(raw: string): string | null {
  const compact = raw.replace(/[\s\-().]/g, "")
  const match = compact.match(/^(?:\+?91|0)?([6-9]\d{9})$/)
  return match ? `+91${match[1]}` : null
}

const MOBILE_MESSAGE = "Enter a 10-digit Indian mobile number."

const mobile = z.string().transform((value, ctx) => {
  const normalized = normalizeIndianMobile(value)
  if (!normalized) {
    ctx.addIssue({ code: "custom", message: MOBILE_MESSAGE })
    return z.NEVER
  }
  return normalized
})

const name = z.string().trim().min(1, "Enter your name.").max(120, "Name is too long.")
const contactName = z.string().trim().min(1).max(120)
const cityId = z.number().int().positive()
const role = z.enum(MOBILITY_ROLES, { error: "Choose Pilot or Passenger." })

export const onboardingSchema = z.object({
  name,
  mobile,
  cityId: cityId.nullable().optional(),
  emergencyName: contactName.nullable().optional(),
  emergencyPhone: mobile.nullable().optional(),
  roles: z
    .array(role)
    .min(1, "Choose at least one role.")
    .max(2)
    .refine((roles) => new Set(roles).size === roles.length, "Each role only once."),
})
export type OnboardingInput = z.infer<typeof onboardingSchema>

export const addRoleSchema = z.object({ role })

export const profileSchema = z
  .object({
    name: name.optional(),
    mobile: mobile.optional(),
    cityId: cityId.optional(),
    emergencyName: contactName.optional(),
    emergencyPhone: mobile.optional(),
    photoPath: z.string().min(1).max(300).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to change.")

/** First validation message, for a 422 the app can show as is. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Some details are not valid."
}

/**
 * Database functions raise the API error code as their message (e.g. `invalid_state`). This turns those,
 * and the few Postgres errors a caller can cause, into the status and wording the apps show.
 */
const FUNCTION_ERRORS: Record<string, [number, string]> = {
  not_signed_in: [401, "Sign in again."],
  onboarding_required: [403, "Finish setting up your account first."],
  already_onboarded: [409, "Your account is already set up."],
  account_suspended: [403, "Your account is suspended. Contact support."],
  role_required: [403, "Your account doesn't have this role yet."],
  pilot_not_approved: [403, "Your pilot account is waiting for approval."],
  invalid_city: [422, "Choose a city where ByPass runs."],
  invalid_path: [422, "That file can't be used here."],
  invalid_point: [422, "That location isn't valid."],
  invalid_seats: [422, "That number of seats isn't possible."],
  invalid_time: [422, "Choose a later departure time."],
  invalid_price: [422, "That price is above the limit for this route."],
  incomplete: [422, "Some details or documents are missing."],
  licence_expired: [422, "Your driving licence has expired."],
  vehicle_not_approved: [403, "Your vehicle isn't approved yet."],
  vehicle_unavailable: [422, "That vehicle type isn't available for this trip."],
  quote_expired: [409, "The price has expired. Check the price again."],
  parcel_required: [422, "Add the parcel details."],
  too_heavy: [422, "The parcel is too heavy for this vehicle."],
  photo_required: [422, "Take a photo of the parcel first."],
  reason_required: [422, "Add a reason."],
  invalid_state: [409, "This can't be done right now."],
  seats_unavailable: [409, "Not enough seats are left."],
  already_booked: [409, "You've already booked this ride."],
  already_taken: [409, "Another pilot accepted this request."],
  offer_expired: [409, "This request is no longer available."],
  too_far: [422, "You're not close enough to the point yet."],
  too_many_codes: [429, "Too many new codes. Contact support."],
  chat_closed: [409, "This chat has closed."],
  rate_limited: [429, "Too many requests. Try again later."],
  not_found: [404, "Not found."],
  invalid_input: [422, "Some details are not valid."],
}

export type MobilityErrorDescription = { status: number; code: string; message: string }

export function describeMobilityError(
  err: { code?: string | null; message?: string | null } | null | undefined
): MobilityErrorDescription | null {
  if (!err) return null
  if (err.code === "P0001" && err.message && FUNCTION_ERRORS[err.message]) {
    const [status, message] = FUNCTION_ERRORS[err.message]
    return { status, code: err.message, message }
  }
  if (err.code === "23514") return { status: 422, code: "invalid_input", message: "Some details are not valid." }
  if (err.code === "23505") return { status: 409, code: "conflict", message: "That already exists." }
  if (err.code === "42501") return { status: 403, code: "forbidden", message: "You can't do that." }
  return null
}
