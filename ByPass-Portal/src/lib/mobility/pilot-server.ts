import "server-only"

import { missingDocuments, type DocumentKind, type DocumentRow } from "@/lib/mobility/pilot"
import type { MobilityCtx } from "@/lib/mobility/server"

export const DOCUMENTS_BUCKET = "mobility-documents"

type Verification = "draft" | "submitted" | "approved" | "rejected"

/** True while the pilot may still change their details and documents. */
export const canEditApplication = (v: Verification) => v === "draft" || v === "rejected"

/**
 * The caller's pilot application: licence, active vehicle, documents and what's still missing.
 * Read with the caller's own session, so RLS limits it to their rows. `null` when they aren't a pilot.
 */
export async function loadPilot(ctx: MobilityCtx) {
  const profile = await ctx.db
    .from("pilot_profiles")
    .select("verification, rejection_reason, licence_number, licence_expiry, active_vehicle_id, reviewed_at")
    .eq("account_id", ctx.authUserId)
    .maybeSingle()
  if (profile.error) return { error: profile.error }
  const p = profile.data
  if (!p) return { data: null }

  const [vehicle, docs] = await Promise.all([
    p.active_vehicle_id
      ? ctx.db
          .from("pilot_vehicles")
          .select("id, vehicle_type, make, model, colour, registration, seats, parcel_capable, status")
          .eq("id", p.active_vehicle_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    ctx.db
      .from("pilot_documents")
      .select("id, kind, vehicle_id, status, review_note, expires_on, created_at")
      .eq("pilot_id", ctx.authUserId)
      .order("created_at", { ascending: false }),
  ])
  const failed = vehicle.error ?? docs.error
  if (failed) return { error: failed }

  const v = vehicle.data
  const documents = (docs.data ?? []).map((d) => ({
    id: d.id as number,
    kind: d.kind as DocumentKind,
    vehicleId: d.vehicle_id as number | null,
    status: d.status as DocumentRow["status"],
    reviewNote: d.review_note as string | null,
    expiresOn: d.expires_on as string | null,
    uploadedAt: d.created_at as string,
  }))
  return {
    data: {
      verification: p.verification as Verification,
      rejectionReason: p.rejection_reason as string | null,
      reviewedAt: p.reviewed_at as string | null,
      canEdit: canEditApplication(p.verification),
      licenceNumber: p.licence_number as string | null,
      licenceExpiry: p.licence_expiry as string | null,
      vehicle: v
        ? {
            id: v.id as number,
            type: v.vehicle_type as string,
            make: v.make as string,
            model: v.model as string,
            colour: v.colour as string,
            registration: v.registration as string,
            seats: v.seats as number,
            parcelCapable: v.parcel_capable as boolean,
            status: v.status as string,
          }
        : null,
      documents,
      missing: missingDocuments(documents, v ? (v.id as number) : null),
    },
  }
}
