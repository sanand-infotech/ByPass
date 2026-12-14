import { z } from "zod"

// "Book a demo" form on the public site. Kept free of server-only imports so
// the unit tests can load it directly.

export const FLEET_SIZES = ["1-10", "11-25", "26-50", "51-100", "100+"] as const
export type FleetSize = (typeof FLEET_SIZES)[number]

const PHONE = /^[+()\d\s.-]{7,25}$/

export const demoRequestSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(120, "Keep your name under 120 characters."),
  email: z.string().trim().toLowerCase().email("Enter a valid work email."),
  company: z
    .string()
    .trim()
    .min(2, "Enter your company name.")
    .max(160, "Keep the company name under 160 characters."),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || PHONE.test(v), "Enter a valid phone number.")
    .transform((v) => v || null),
  fleetSize: z
    .union([z.enum(FLEET_SIZES), z.literal("")], { error: "Choose a fleet size." })
    .transform((v) => v || null),
  message: z
    .string()
    .trim()
    .max(1500, "Keep the message under 1,500 characters.")
    .transform((v) => v || null),
})

export type DemoRequest = z.output<typeof demoRequestSchema>
export type DemoRequestField = keyof z.input<typeof demoRequestSchema>
export type DemoRequestValues = Record<DemoRequestField | "website", string>

export const DEMO_REQUEST_FIELDS: (DemoRequestField | "website")[] = [
  "name",
  "email",
  "company",
  "phone",
  "fleetSize",
  "message",
  "website",
]

/** Reads the form's text fields; anything missing or non-text becomes "". */
export function readDemoRequest(get: (key: string) => unknown): DemoRequestValues {
  const out = {} as DemoRequestValues
  for (const key of DEMO_REQUEST_FIELDS) {
    const v = get(key)
    out[key] = typeof v === "string" ? v : ""
  }
  return out
}

/**
 * Cheap bot filter: the hidden "website" field is invisible to people, and
 * real enquiries rarely paste several links.
 */
export function isLikelySpam(values: Pick<DemoRequestValues, "website" | "message">) {
  if (values.website.trim() !== "") return true
  const links = values.message.match(/https?:\/\//gi)?.length ?? 0
  return links > 2
}

export function demoRequestFieldErrors(error: z.ZodError) {
  const errors: Partial<Record<DemoRequestField, string>> = {}
  for (const issue of error.issues) {
    const key = issue.path[0] as DemoRequestField
    errors[key] ??= issue.message
  }
  return errors
}
