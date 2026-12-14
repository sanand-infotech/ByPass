"use server"

import { revalidatePath } from "next/cache"

import { portal } from "@/lib/portal"

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim()
const optional = (f: FormData, k: string) => text(f, k) || null

export type CreateOrgState =
  | { status: "idle" }
  | { status: "error"; error: string }
  | { status: "done"; orgName: string; ownerEmail: string; temporaryPassword: string }

/** Creates an organisation and its owner through the portal. The temporary password is shown once. */
export async function createOrganization(_prev: CreateOrgState, f: FormData): Promise<CreateOrgState> {
  const res = await portal<{ org: { id: number; name: string }; owner: { email: string; temporaryPassword: string } }>("/orgs", {
    method: "POST",
    body: {
      name: text(f, "name"),
      serviceModel: text(f, "serviceModel") === "managed" ? "managed" : "portal_only",
      city: optional(f, "city"),
      timeZone: optional(f, "timeZone"),
      owner: { name: text(f, "ownerName"), email: text(f, "ownerEmail"), mobile: optional(f, "ownerMobile") },
    },
  })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/organizations")
  revalidatePath("/")
  return {
    status: "done",
    orgName: res.data.org.name,
    ownerEmail: res.data.owner.email,
    temporaryPassword: res.data.owner.temporaryPassword,
  }
}

export type BookTripState = { status: "idle" } | { status: "error"; error: string } | { status: "done"; tripNumber: string; date: string }

function address(f: FormData, prefix: "pickup" | "drop") {
  return {
    street: text(f, `${prefix}Street`),
    city: text(f, `${prefix}City`),
    state: text(f, `${prefix}State`),
    zipcode: text(f, `${prefix}Pincode`),
  }
}

/**
 * Books a trip in the chosen organisation. A new passenger (name filled in) is added first.
 * All validation happens in the portal, with the same rules as the portal's own trip form.
 */
export async function bookTrip(_prev: BookTripState, f: FormData): Promise<BookTripState> {
  const orgId = Number(text(f, "orgId"))
  if (!orgId) return { status: "error", error: "Choose an organisation." }

  let passengerId = Number(text(f, "passengerId")) || 0
  const newName = text(f, "newPassengerName")
  if (newName) {
    const created = await portal<{ id: number }>(`/orgs/${orgId}/passengers`, {
      method: "POST",
      body: { name: newName, mobile: optional(f, "newPassengerMobile") },
    })
    if (!created.ok) return { status: "error", error: `Passenger: ${created.error}` }
    passengerId = created.data.id
  }
  if (!passengerId) return { status: "error", error: "Choose a passenger or add a new one." }

  const pickUpAddress = address(f, "pickup")
  const dropOffAddress = address(f, "drop")
  if (!pickUpAddress.street || !pickUpAddress.city) return { status: "error", error: "Enter the pickup street and city." }
  if (!dropOffAddress.street || !dropOffAddress.city) return { status: "error", error: "Enter the drop-off street and city." }

  const round = text(f, "tripType") === "round"
  const res = await portal<{ id: number; tripNumber: string; date: string }>(`/orgs/${orgId}/trips`, {
    method: "POST",
    body: {
      passengerId,
      driverId: Number(text(f, "driverId")) || null,
      tripDate: text(f, "tripDate"),
      tripTime: text(f, "tripTime"),
      tripType: round ? "round" : "one",
      returnTripTime: round ? optional(f, "returnTime") : null,
      pickUpAddress,
      dropOffAddress,
      pickupComment: optional(f, "pickupComment"),
      destinationName: optional(f, "destinationName"),
    },
  })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/trips")
  revalidatePath("/")
  return { status: "done", tripNumber: res.data.tripNumber, date: res.data.date }
}
