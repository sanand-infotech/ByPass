"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { z } from "zod"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDrivers } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"
import type { DocumentReviewStatus } from "@/lib/supabase/database.types"
import { describeDbError } from "@/lib/api/db-errors"
import { notifyDriver } from "@/lib/services/trip-notify"
import {
  allowedDecisions,
  DOCUMENT_KIND_LABEL,
  noteRequired,
  statusForDecision,
  type ReviewDecision,
  type ReviewStatus,
} from "@/lib/verification/rules"

export type ActionResult = { ok: true } | { ok: false; error: string }

/** What the driver is told about a review decision. */
function reviewMessage(what: string, decision: ReviewDecision, note?: string): { title: string; message: string } {
  const why = note ? ` ${note}` : ""
  switch (decision) {
    case "verified":
      return { title: `${what} approved`, message: `Your ${what.toLowerCase()} was approved.` }
    case "rejected":
      return { title: `${what} needs attention`, message: `Please upload your ${what.toLowerCase()} again.${why}` }
    case "change_approved":
      return { title: "Change request approved", message: `You can now update your ${what.toLowerCase()} in the app.` }
    case "change_denied":
      return { title: "Change request declined", message: `Your request to change your ${what.toLowerCase()} was declined.${why}` }
  }
}

const PROFILE_FIELD_LABEL: Record<string, string> = {
  name: "name",
  email: "email",
  mobile: "phone number",
  phone: "phone number",
  address: "address",
}

const decisionSchema = z.object({
  id: z.number().int().positive(),
  decision: z.enum(["verified", "rejected", "change_approved", "change_denied"]),
  note: z.string().trim().max(500).optional(),
})

async function requireReviewer() {
  const user = await requireCurrentUser()
  if (!user.orgId || !canControlDrivers(user)) return null
  return user as typeof user & { orgId: number }
}

async function reviewItem(
  table: "driver_documents" | "driver_vehicle_details",
  input: { id: number; decision: ReviewDecision; note?: string }
): Promise<ActionResult> {
  const user = await requireReviewer()
  if (!user) return { ok: false, error: "You don't have permission to review driver paperwork." }
  const parsed = decisionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid review." }
  const { id, decision, note } = parsed.data
  if (noteRequired(decision) && !note) {
    return { ok: false, error: "Add a note so the driver knows what to fix." }
  }

  const supabase = await createClient()
  // Only documents have a kind; vehicle paperwork is one record per vehicle.
  const { data: row, error: readErr } = (await supabase
    .from(table)
    .select(table === "driver_documents" ? "id, review_status, driver_id, kind" : "id, review_status, driver_id")
    .eq("id", id)
    .eq("org_id", user.orgId)
    .maybeSingle()) as {
    data: { id: number; review_status: DocumentReviewStatus; driver_id: number; kind?: string } | null
    error: { code?: string; message?: string } | null
  }
  if (readErr) return { ok: false, error: describeDbError(readErr).message }
  if (!row) return { ok: false, error: "Item not found." }

  if (!allowedDecisions(row.review_status as ReviewStatus).includes(decision)) {
    return { ok: false, error: "This item changed since you opened it. Refresh and try again." }
  }

  // Compare-and-set on the status we read, so two reviewers can't overwrite each other.
  const { data: updated, error } = await supabase
    .from(table)
    .update({
      review_status: statusForDecision(decision),
      review_note: note || null,
      reviewed_at: new Date().toISOString(),
      reviewed_by: user.id,
    })
    .eq("id", id)
    .eq("org_id", user.orgId)
    .eq("review_status", row.review_status)
    .select("id")
  if (error) return { ok: false, error: describeDbError(error).message }
  if (!updated?.length) return { ok: false, error: "Someone else already reviewed this item." }

  const what =
    table === "driver_vehicle_details"
      ? "Vehicle details"
      : DOCUMENT_KIND_LABEL[row.kind ?? ""] ?? "Document"
  const orgId = user.orgId
  const driverId = row.driver_id
  after(() => notifyDriver(supabase, orgId, driverId, { category: "documents", ...reviewMessage(what, decision, note) }))

  revalidatePath("/driver-verification")
  return { ok: true }
}

export async function reviewDocument(input: { id: number; decision: ReviewDecision; note?: string }) {
  return reviewItem("driver_documents", input)
}

export async function reviewVehiclePaperwork(input: { id: number; decision: ReviewDecision; note?: string }) {
  return reviewItem("driver_vehicle_details", input)
}

export async function reviewProfileRequest(input: {
  id: number
  decision: "approved" | "rejected"
  note?: string
}): Promise<ActionResult> {
  const user = await requireReviewer()
  if (!user) return { ok: false, error: "You don't have permission to review profile changes." }
  const parsed = z
    .object({
      id: z.number().int().positive(),
      decision: z.enum(["approved", "rejected"]),
      note: z.string().trim().max(500).optional(),
    })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid review." }
  const { id, decision, note } = parsed.data
  if (decision === "rejected" && !note) {
    return { ok: false, error: "Add a note explaining the rejection." }
  }

  const supabase = await createClient()
  // Approving fires a database trigger that applies the change to the driver's profile.
  const { data: updated, error } = await supabase
    .from("profile_change_requests")
    .update({
      status: decision,
      resolution_note: note || null,
      reviewed_by: user.uuid,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("org_id", user.orgId)
    .eq("status", "pending")
    .select("id, driver_id, field")
  if (error) return { ok: false, error: describeDbError(error).message }
  if (!updated?.length) return { ok: false, error: "This request is no longer pending." }

  const request = updated[0]
  const field = PROFILE_FIELD_LABEL[request.field] ?? request.field.replace(/_/g, " ")
  const orgId = user.orgId
  after(() =>
    notifyDriver(supabase, orgId, request.driver_id, {
      category: "documents",
      title: decision === "approved" ? "Profile change approved" : "Profile change declined",
      message:
        decision === "approved"
          ? `Your ${field} was updated.`
          : `Your request to change your ${field} was declined.${note ? ` ${note}` : ""}`,
    })
  )

  revalidatePath("/driver-verification")
  revalidatePath("/drivers")
  return { ok: true }
}

/** Short-lived link to a private document image, only for files under this organisation. */
export async function getDocumentSignedUrl(
  path: string
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const user = await requireReviewer()
  if (!user) return { ok: false, error: "You don't have permission to view documents." }
  if (!path || path.includes("..") || !path.startsWith(`orgs/${user.orgId}/`)) {
    return { ok: false, error: "Invalid document path." }
  }
  const supabase = await createClient()
  const { data, error } = await supabase.storage.from("driver-documents").createSignedUrl(path, 300)
  if (error || !data?.signedUrl) return { ok: false, error: "Could not open the document." }
  return { ok: true, url: data.signedUrl }
}
