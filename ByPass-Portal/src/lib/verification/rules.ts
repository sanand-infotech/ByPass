/**
 * Review workflow for driver documents and vehicle paperwork. Mirrors the
 * database guard (guard_driver_review): the office decides, the driver
 * re-submits after a rejection or an approved change.
 */
export type ReviewStatus =
  | "submitted"
  | "verified"
  | "rejected"
  | "change_requested"
  | "change_approved"

export type ReviewDecision = "verified" | "rejected" | "change_approved" | "change_denied"

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  submitted: "Awaiting review",
  verified: "Verified",
  rejected: "Rejected",
  change_requested: "Change requested",
  change_approved: "Change approved",
}

/** Which decisions the office can make from the current status. */
export function allowedDecisions(status: ReviewStatus): ReviewDecision[] {
  switch (status) {
    case "submitted":
      return ["verified", "rejected"]
    case "change_requested":
      return ["change_approved", "change_denied"]
    default:
      return [] // verified is locked; rejected / change_approved wait for the driver
  }
}

/** Status stored when a decision is applied. Denying a change re-locks the verified item. */
export function statusForDecision(decision: ReviewDecision): ReviewStatus {
  return decision === "change_denied" ? "verified" : decision
}

/** A rejection or denial must tell the driver why. */
export function noteRequired(decision: ReviewDecision): boolean {
  return decision === "rejected" || decision === "change_denied"
}

export const DOCUMENT_KIND_LABEL: Record<string, string> = {
  profile_photo: "Profile photo",
  driving_licence: "Driving licence",
  national_id: "National ID",
  vehicle_registration: "Vehicle registration",
}
