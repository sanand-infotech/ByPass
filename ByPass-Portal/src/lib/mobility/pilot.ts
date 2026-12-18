import { z } from "zod"

/**
 * Pilot application rules (/api/v1/mobility/pilot/*): licence, vehicle and documents. Pure, so they can be unit
 * tested. The database functions check the same things again (mobility.pilot_save_onboarding, pilot_submit).
 */

export const VEHICLE_TYPES = ["bike", "auto", "car"] as const
export type VehicleType = (typeof VEHICLE_TYPES)[number]

/** Most passengers a vehicle can take (mobility.pilot_save_onboarding). */
export const MAX_SEATS: Record<VehicleType, number> = { bike: 1, auto: 3, car: 7 }

export const DOCUMENT_KINDS = ["driving_licence", "photo", "vehicle_rc", "insurance"] as const
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

/** These belong to the vehicle (pilot_documents.vehicle_id is set); the others to the pilot. */
export const VEHICLE_DOCUMENTS: readonly DocumentKind[] = ["vehicle_rc", "insurance"]

export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  driving_licence: "Driving licence",
  photo: "Your photo",
  vehicle_rc: "Vehicle RC",
  insurance: "Vehicle insurance",
}

export const UPLOAD_TYPES = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" } as const
export type UploadType = keyof typeof UPLOAD_TYPES

/** "gj 01 ab-1234" → "GJ01AB1234". */
export const normalizeRegistration = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "")
/** "GJ01 2020 0012345" → "GJ0120200012345". Hyphens are kept: some states print them. */
export const normalizeLicence = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9-]/g, "")

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.")

/** Today in India, as YYYY-MM-DD. */
export function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now)
}

export function pilotOnboardingSchema(today = todayInIndia()) {
  return z
    .object({
      licenceNumber: z
        .string()
        .transform(normalizeLicence)
        .pipe(z.string().regex(/^[A-Z0-9-]{8,20}$/, "Enter the licence number as printed on your licence.")),
      licenceExpiry: isoDate.refine((d) => d > today, "Your driving licence has expired."),
      vehicle: z.object({
        type: z.enum(VEHICLE_TYPES, { error: "Choose bike, auto or car." }),
        make: z.string().trim().min(1, "Enter the vehicle make.").max(60),
        model: z.string().trim().min(1, "Enter the vehicle model.").max(60),
        colour: z.string().trim().min(1, "Enter the vehicle colour.").max(30),
        registration: z
          .string()
          .transform(normalizeRegistration)
          .pipe(z.string().regex(/^[A-Z0-9]{6,12}$/, "Enter the registration number, like GJ01AB1234.")),
        seats: z.number().int().min(1, "Enter the number of seats."),
        parcelCapable: z.boolean().optional(),
      }),
    })
    .refine((v) => v.vehicle.seats <= MAX_SEATS[v.vehicle.type], {
      message: "That number of seats isn't possible for this vehicle.",
      path: ["vehicle", "seats"],
    })
}
export type PilotOnboardingInput = z.infer<ReturnType<typeof pilotOnboardingSchema>>

export const uploadRequestSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS, { error: "Choose a document type." }),
  contentType: z.enum(Object.keys(UPLOAD_TYPES) as [UploadType, ...UploadType[]], {
    error: "Upload a JPG, PNG or PDF file.",
  }),
})

export const addDocumentSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS, { error: "Choose a document type." }),
  path: z.string().min(1).max(300),
  expiresOn: isoDate.nullable().optional(),
})

/** Where a pilot's upload goes: their own folder, a name the server chooses. */
export function documentPath(accountId: string, kind: DocumentKind, contentType: UploadType, nonce: string): string {
  return `${accountId}/${kind}-${nonce}.${UPLOAD_TYPES[contentType]}`
}

/** True only for a path documentPath made for this account and document type. */
export function isOwnDocumentPath(accountId: string, kind: DocumentKind, path: string): boolean {
  const prefix = `${accountId}/${kind}-`
  if (!path.startsWith(prefix)) return false
  return /^[a-z0-9-]{8,64}\.(jpg|png|pdf)$/.test(path.slice(prefix.length))
}

export type DocumentRow = { kind: DocumentKind; vehicleId: number | null; status: "pending" | "approved" | "rejected" }

/** The documents pilot_submit still wants, in the order the app asks for them. */
export function missingDocuments(docs: DocumentRow[], activeVehicleId: number | null): DocumentKind[] {
  return DOCUMENT_KINDS.filter(
    (kind) =>
      !docs.some(
        (d) =>
          d.kind === kind &&
          d.status !== "rejected" &&
          (!VEHICLE_DOCUMENTS.includes(kind) || (activeVehicleId !== null && d.vehicleId === activeVehicleId))
      )
  )
}
