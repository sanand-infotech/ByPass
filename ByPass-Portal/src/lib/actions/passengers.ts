"use server"

import { revalidatePath } from "next/cache"
import { describeDbError } from "@/lib/api/db-errors"
import { z } from "zod"

import { inviteUser } from "@/lib/actions/invite-user"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlPassengers } from "@/lib/auth/permissions"
import {
  getPassengerDetail,
  getPast10TripsForPassenger,
  type PassengerDetail,
  type PassengerPastTrip,
} from "@/lib/data/passengers"
import { createClient } from "@/lib/supabase/server"
import { missingColumn } from "@/lib/supabase/optional-columns"
import {
  editPassengerFormSchema,
  passengerFormSchema,
  type EditPassengerFormValues,
  type PassengerFormValues,
} from "@/lib/validations/passenger"

export type ActionResult = { ok: true } | { ok: false; error: string }
export type CreatePassengerResult =
  | { ok: true; phone: string; name: string; passengerId: number | null }
  | { ok: false; error: string }

/** Not a mutation — see the identical note on getTripDetailAction in
 * actions/trips.ts for why a read lives in this "actions" file. */
export async function getPassengerDetailAction(
  passengerId: number
): Promise<{ detail: PassengerDetail; pastTrips: PassengerPastTrip[] } | null> {
  const user = await requireCurrentUser()
  if (!user.orgId) return null
  const detail = await getPassengerDetail(user.orgId, passengerId)
  if (!detail) return null
  const pastTrips = await getPast10TripsForPassenger(user.orgId, passengerId)
  return { detail, pastTrips }
}

export async function createPassenger(
  values: PassengerFormValues
): Promise<CreatePassengerResult> {
  const user = await requireCurrentUser()
  if (!canControlPassengers(user)) {
    return { ok: false, error: "You don't have permission to add passengers." }
  }
  const parsed = passengerFormSchema.safeParse(values)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  }
  const v = parsed.data

  const result = await inviteUser({
    userData: {
      org_id: user.orgId,
      name: `${v.firstName.trim()} ${v.lastName.trim()}`,
      mobile: v.mobile.trim(),
      email: v.email || null,
      user_type: "passenger",
      address: { street: v.street, city: v.city, state: v.state, zipcode: v.zipcode },
    },
    passengersTable: {
      org_id: user.orgId,
      dob: v.dob || null,
      client_code: v.clientCode.trim(),
      comment: v.comment.trim(),
    },
  })

  if (!result.ok) return result
  if (!result.phone) {
    return { ok: false, error: "Passenger created, but no phone was returned." }
  }

  // The function returns only the phone; find the new row so the dialog can offer "Book trip".
  const name = `${v.firstName.trim()} ${v.lastName.trim()}`
  const passengerId = await findNewPassengerId(user.orgId, result.phone)

  revalidatePath("/passengers")
  return { ok: true, phone: result.phone, name, passengerId }
}

export async function updatePassenger(
  passengerId: number,
  passengerUuid: string,
  values: EditPassengerFormValues
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlPassengers(user)) {
    return { ok: false, error: "You don't have permission to edit passengers." }
  }
  const parsed = editPassengerFormSchema.safeParse(values)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  }
  const v = parsed.data

  const supabase = await createClient()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  // The users row is found through the passenger in this org, never trusted from the client.
  const { data: owner } = await supabase.from("passengers").select("uuid, dob, client_code, comment").eq("id", passengerId).eq("org_id", user.orgId).maybeSingle()
  if (!owner?.uuid || owner.uuid !== passengerUuid) return { ok: false, error: "That passenger isn't in your organization." }

  // Two separate updates, same as PassengerController.updatePassenger —
  // email and address are untouched here, matching the original (neither
  // is editable through this form).
  // passengers first, then users; a failed users update puts the passengers fields back.
  const { error: passengerError } = await supabase
    .from("passengers")
    .update({ dob: v.dob || null, client_code: v.clientCode.trim(), comment: v.comment.trim() })
    .eq("id", passengerId)
    .eq("org_id", user.orgId)
  if (passengerError) return { ok: false, error: describeDbError(passengerError).message }
  const { error: userError } = await supabase
    .from("users")
    .update({ name: `${v.firstName.trim()} ${v.lastName.trim()}`, mobile: v.mobile.trim() })
    .eq("uuid", owner.uuid)
    .eq("org_id", user.orgId)
  if (userError) {
    const { error: revertError } = await supabase
      .from("passengers")
      .update({ dob: owner.dob, client_code: owner.client_code, comment: owner.comment })
      .eq("id", passengerId)
      .eq("org_id", user.orgId)
    if (revertError) console.error(`[passengers] reverting passenger ${passengerId} failed`, revertError)
    return { ok: false, error: describeDbError(userError).message }
  }

  revalidatePath("/passengers")
  return { ok: true }
}

export async function setPassengerActive(
  passengerId: number,
  isActive: boolean
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  // The Flutter original only permission-gates Disable, not Enable — an
  // inconsistency, not a deliberate "anyone can re-enable" design. Both
  // are gated the same way here.
  if (!canControlPassengers(user)) {
    return {
      ok: false,
      error: `You don't have permission to ${isActive ? "enable" : "disable"} passengers.`,
    }
  }

  const supabase = await createClient()
  // Matches the Flutter comment verbatim: this only flips the passengers
  // row. It does not touch the Supabase Auth account — access control for
  // a disabled passenger is enforced elsewhere, in the rider app's login
  // flow, not here.
  const { error } = await supabase
    .from("passengers")
    .update({ is_active: isActive })
    .eq("id", passengerId)
    .eq("org_id", user.orgId as number)

  if (error) return { ok: false, error: describeDbError(error).message }

  revalidatePath("/passengers")
  return { ok: true }
}

const tripDefaultsSchema = z.object({
  spaceType: z.enum(["amb", "wch", "str", "brk"]).nullable(),
  fundingSourceId: z.number().int().positive().nullable(),
  preferredDriverId: z.number().int().positive().nullable(),
  homePhone: z.string().trim().max(20, "Home phone is too long"),
  language: z.string().trim().max(40, "Language is too long"),
})

export type PassengerTripDefaultsValues = z.infer<typeof tripDefaultsSchema>

/** Saves what new trips for this passenger start with: space type, funding source, preferred driver; plus home phone and language. */
export async function updatePassengerTripDefaults(passengerId: number, values: PassengerTripDefaultsValues): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlPassengers(user)) return { ok: false, error: "You don't have permission to edit passengers." }
  const parsed = tripDefaultsSchema.safeParse(values)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  const v = parsed.data
  const supabase = await createClient()

  const [{ data: source }, { data: driver }] = await Promise.all([
    v.fundingSourceId
      ? supabase.from("funding_sources").select("id").eq("org_id", user.orgId).eq("id", v.fundingSourceId).maybeSingle()
      : Promise.resolve({ data: null }),
    v.preferredDriverId
      ? supabase.from("drivers").select("id").eq("org_id", user.orgId).eq("id", v.preferredDriverId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (v.fundingSourceId && !source) return { ok: false, error: "Funding source not found." }
  if (v.preferredDriverId && !driver) return { ok: false, error: "Driver not found in your organization." }

  const { error } = await supabase
    .from("passengers")
    .update({
      default_space_type: v.spaceType,
      default_funding_source_id: v.fundingSourceId,
      preferred_driver_id: v.preferredDriverId,
      home_phone: v.homePhone || null,
      language: v.language || null,
    })
    .eq("id", passengerId)
    .eq("org_id", user.orgId)
  if (error) {
    return { ok: false, error: missingColumn(error) ? "Trip defaults aren't enabled in this database yet (migration not applied)." : describeDbError(error).message }
  }
  revalidatePath(`/passengers/${passengerId}`)
  revalidatePath("/passengers")
  return { ok: true }
}

async function findNewPassengerId(orgId: number | null, phone: string): Promise<number | null> {
  if (!orgId) return null
  const supabase = await createClient()
  const { data: u } = await supabase
    .from("users")
    .select("uuid")
    .eq("org_id", orgId)
    .eq("user_type", "passenger")
    .eq("mobile", phone)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!u?.uuid) return null
  const { data: p } = await supabase
    .from("passengers")
    .select("id")
    .eq("org_id", orgId)
    .eq("uuid", u.uuid)
    .maybeSingle()
  return p?.id ?? null
}
