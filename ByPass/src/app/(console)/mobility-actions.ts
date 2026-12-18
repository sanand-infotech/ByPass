"use server"

import { revalidatePath } from "next/cache"

import { toPaise } from "@/lib/format"
import { portal, type FareRule, type MobilityAccount, type PilotDetail } from "@/lib/portal"
import type { FormState } from "./org-actions"

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function pilotId(f: FormData): string | null {
  const id = text(f, "pilotId").toLowerCase()
  return UUID.test(id) ? id : null
}

function afterPilotChange(id: string) {
  revalidatePath(`/pilots/${id}`)
  revalidatePath("/pilots")
  revalidatePath(`/people/${id}`)
}

// ------------------------------------------------------------------ pilot reviews

export async function reviewDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const id = pilotId(f)
  const documentId = Number(text(f, "documentId"))
  const status = text(f, "status") === "rejected" ? "rejected" : "approved"
  if (!id || !Number.isInteger(documentId)) return { status: "error", error: "Invalid document." }
  const res = await portal<PilotDetail>(`/mobility/documents/${documentId}/review`, {
    method: "POST",
    body: { status, note: text(f, "note") || undefined },
  })
  if (!res.ok) return { status: "error", error: res.error }
  afterPilotChange(id)
  return { status: "done", message: status === "approved" ? "Document approved." : "Document rejected." }
}

export async function approvePilot(_prev: FormState, f: FormData): Promise<FormState> {
  const id = pilotId(f)
  if (!id) return { status: "error", error: "Invalid pilot." }
  const res = await portal<PilotDetail>(`/mobility/pilots/${id}/approve`, { method: "POST" })
  if (!res.ok) return { status: "error", error: res.error }
  afterPilotChange(id)
  return { status: "done", message: `${res.data.name} is approved and can go online.` }
}

export async function rejectPilot(_prev: FormState, f: FormData): Promise<FormState> {
  const id = pilotId(f)
  if (!id) return { status: "error", error: "Invalid pilot." }
  const res = await portal<PilotDetail>(`/mobility/pilots/${id}/reject`, { method: "POST", body: { reason: text(f, "reason") } })
  if (!res.ok) return { status: "error", error: res.error }
  afterPilotChange(id)
  return { status: "done", message: "Sent back to the pilot with your reason." }
}

// ------------------------------------------------------------------ accounts

function accountRole(f: FormData): "pilot" | "passenger" | undefined {
  const r = text(f, "role")
  return r === "pilot" || r === "passenger" ? r : undefined
}

export async function suspendMobilityAccount(_prev: FormState, f: FormData): Promise<FormState> {
  const id = pilotId(f)
  if (!id) return { status: "error", error: "Invalid account." }
  const role = accountRole(f)
  const res = await portal<MobilityAccount>(`/mobility/accounts/${id}/suspend`, { method: "POST", body: { role, reason: text(f, "reason") } })
  if (!res.ok) return { status: "error", error: res.error }
  afterPilotChange(id)
  revalidatePath("/people")
  return { status: "done", message: role ? `${role === "pilot" ? "Pilot" : "Passenger"} role suspended.` : "Account suspended." }
}

export async function restoreMobilityAccount(_prev: FormState, f: FormData): Promise<FormState> {
  const id = pilotId(f)
  if (!id) return { status: "error", error: "Invalid account." }
  const role = accountRole(f)
  const res = await portal<MobilityAccount>(`/mobility/accounts/${id}/restore`, { method: "POST", body: { role } })
  if (!res.ok) return { status: "error", error: res.error }
  afterPilotChange(id)
  revalidatePath("/people")
  return { status: "done", message: role ? `${role === "pilot" ? "Pilot" : "Passenger"} role restored.` : "Account restored." }
}

// ------------------------------------------------------------------ fares

export async function saveFareRule(_prev: FormState, f: FormData): Promise<FormState> {
  const service = text(f, "service")
  const money = (k: string, required = true): number | null | "bad" => {
    const raw = text(f, k)
    if (!raw) return required ? "bad" : null
    return toPaise(raw) ?? "bad"
  }
  const fields = {
    basePaise: money("base"),
    perKmPaise: money("perKm"),
    perMinPaise: money("perMin"),
    minimumPaise: money("minimum"),
    waitPerMinPaise: money("waitPerMin"),
    parcelMediumPaise: service === "parcel" ? money("parcelMedium") : 0,
    parcelLargePaise: service === "parcel" ? money("parcelLarge") : 0,
    sharedMaxPerKmPaise: service === "shared" ? money("sharedMaxPerKm") : null,
  }
  if (Object.values(fields).includes("bad")) {
    return { status: "error", error: "Enter every amount in rupees, like 35 or 12.50." }
  }
  const freeWaitMin = Number(text(f, "freeWaitMin"))
  const commissionPct = Number(text(f, "commissionPct"))
  const parcelMaxKg = service === "parcel" ? Number(text(f, "parcelMaxKg")) : null
  if (!Number.isInteger(freeWaitMin) || !Number.isFinite(commissionPct) || (parcelMaxKg !== null && !(parcelMaxKg > 0))) {
    return { status: "error", error: "Check the waiting minutes, commission and parcel weight." }
  }

  const res = await portal<FareRule>("/mobility/fare-rules", {
    method: "POST",
    body: {
      cityId: Number(text(f, "cityId")),
      vehicleType: text(f, "vehicleType"),
      service,
      ...fields,
      freeWaitMin,
      commissionPct,
      parcelMaxKg,
    },
  })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/fares")
  return { status: "done", message: "Saved. New trips use these prices; earlier trips keep theirs." }
}

// ------------------------------------------------------------------ payments

const PAYMENT_CHANGES = ["refunded", "waived", "disputed", "collected"] as const
const PAYMENT_DONE: Record<(typeof PAYMENT_CHANGES)[number], string> = {
  refunded: "Refund recorded. The passenger is told.",
  waived: "Fare waived.",
  disputed: "Marked as disputed.",
  collected: "Recorded as paid.",
}

export async function setPaymentStatus(_prev: FormState, f: FormData): Promise<FormState> {
  const id = Number(text(f, "paymentId"))
  const status = PAYMENT_CHANGES.find((s) => s === text(f, "status"))
  const note = text(f, "note")
  if (!Number.isInteger(id) || id <= 0) return { status: "error", error: "Invalid payment." }
  if (!status) return { status: "error", error: "Choose what to record." }
  if (note.length < 3) return { status: "error", error: "Add a reason (at least 3 characters)." }
  const res = await portal<{ id: number; status: string }>(`/mobility/payments/${id}`, { method: "POST", body: { status, note } })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/payments")
  return { status: "done", message: PAYMENT_DONE[status] }
}
