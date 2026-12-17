"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import { portal, type BillingPlan, type OrgDetail } from "@/lib/portal"

/** Organisation management in the console. Every rule is checked again in the portal. */

export type FormState =
  | { status: "idle" }
  | { status: "error"; error: string }
  | { status: "done"; message: string; secret?: { label: string; value: string } }

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim()

function refresh(orgId: number) {
  revalidatePath(`/organizations/${orgId}`)
  revalidatePath("/organizations")
  revalidatePath("/")
}

export async function updateOrganization(_prev: FormState, f: FormData): Promise<FormState> {
  const orgId = Number(text(f, "orgId"))
  const res = await portal<OrgDetail>(`/orgs/${orgId}`, {
    method: "PATCH",
    body: {
      name: text(f, "name"),
      city: text(f, "city") || null,
      timeZone: text(f, "timeZone") || "Asia/Kolkata",
      serviceModel: text(f, "serviceModel") === "managed" ? "managed" : "portal_only",
    },
  })
  if (!res.ok) return { status: "error", error: res.error }
  refresh(orgId)
  return { status: "done", message: "Saved." }
}

export async function changeOrganizationStatus(_prev: FormState, f: FormData): Promise<FormState> {
  const orgId = Number(text(f, "orgId"))
  const action = text(f, "action")
  const res = await portal<{ org: OrgDetail; accounts: { total: number; failed: number } }>(`/orgs/${orgId}/status`, {
    method: "POST",
    body: { action, reason: text(f, "reason") || undefined },
  })
  if (!res.ok) return { status: "error", error: res.error }
  refresh(orgId)
  // The form that sent this disappears with the old status, so the result is shown by the page.
  const { total, failed } = res.data.accounts
  redirect(`/organizations/${orgId}?changed=${action}&accounts=${total}&failed=${failed}`)
}

export async function eraseOrganization(_prev: FormState, f: FormData): Promise<FormState> {
  const orgId = Number(text(f, "orgId"))
  const res = await portal<{ accountsRemoved: number; accountsFailed: number }>(`/orgs/${orgId}`, {
    method: "DELETE",
    body: { confirmName: text(f, "confirmName") },
  })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/organizations")
  revalidatePath("/")
  redirect(`/organizations?status=deleted&erased=${res.data.accountsRemoved}`)
}

export async function resetUserPassword(_prev: FormState, f: FormData): Promise<FormState> {
  const orgId = Number(text(f, "orgId"))
  const uuid = text(f, "uuid")
  const mode = text(f, "mode") === "email" ? "email" : "temporary"
  const res = await portal<{ mode: "temporary"; email: string | null; temporaryPassword: string } | { mode: "email"; email: string }>(
    `/orgs/${orgId}/users/${uuid}/password`,
    { method: "POST", body: { mode } }
  )
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath(`/organizations/${orgId}`)
  if (res.data.mode === "email") return { status: "done", message: `Reset code emailed to ${res.data.email}.` }
  return {
    status: "done",
    message: "New temporary password set. They must choose their own at the next sign-in.",
    secret: { label: res.data.email ?? "Temporary password", value: res.data.temporaryPassword },
  }
}

/** Removes a person's authenticator app (lost phone). They set it up again at the next sign-in if required. */
export async function resetUserTwoStep(_prev: FormState, f: FormData): Promise<FormState> {
  const orgId = Number(text(f, "orgId"))
  const uuid = text(f, "uuid")
  const res = await portal<{ removed: number }>(`/orgs/${orgId}/users/${uuid}/two-step`, { method: "DELETE" })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath(`/organizations/${orgId}`)
  return { status: "done", message: "Two-step sign-in reset. They sign in with their password and set it up again." }
}

export async function saveBillingPlan(_prev: FormState, f: FormData): Promise<FormState> {
  const orgId = Number(text(f, "orgId"))
  const res = await portal<BillingPlan>(`/orgs/${orgId}/billing-plan`, {
    method: "PATCH",
    body: {
      monthlyFee: text(f, "monthlyFee") || "0",
      perTripFee: text(f, "perTripFee") || "0",
      includedTrips: text(f, "includedTrips") || "0",
      taxPercent: text(f, "taxPercent") || "0",
      paymentTermsDays: text(f, "paymentTermsDays") || "15",
      billingEmail: text(f, "billingEmail") || null,
      gstin: text(f, "gstin") || null,
      billingAddress: text(f, "billingAddress") || null,
      notes: text(f, "notes") || null,
    },
  })
  if (!res.ok) return { status: "error", error: res.error }
  refresh(orgId)
  revalidatePath("/billing")
  return { status: "done", message: "Billing plan saved." }
}
