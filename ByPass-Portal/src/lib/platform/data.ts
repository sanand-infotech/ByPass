import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { createAccountWithProfile } from "@/lib/actions/create-driver-account"
import type { Database, OrgServiceModel, OrgStatus, TripStatus } from "@/lib/supabase/database.types"
import { recordTripEvent } from "@/lib/trips/events"
import { buildTripInsert, createTripSchema } from "@/lib/trips/create"
import { isValidDateString, todayIsoInZone } from "@/lib/platform/dates"

/**
 * Cross-organisation reads and writes for the ByPass root console. Every function takes the
 * service-role client from authenticatePlatformRequest, so callers must have checked platform
 * access first. Trip and account rules come from the same helpers the portal uses.
 */

type Admin = SupabaseClient<Database>

const PLATFORM_ZONE = "Asia/Kolkata"

// ------------------------------------------------------------------ organisations

export type PlatformOrg = {
  id: number
  name: string
  serviceModel: OrgServiceModel
  status: OrgStatus
  statusReason: string | null
  city: string | null
  timeZone: string | null
  createdAt: string
  owner: { name: string | null; email: string | null } | null
  counts: { drivers: number; passengers: number; tripsToday: number; tripsUpcoming: number }
}

async function countRows(q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count, error } = await q
  return error ? 0 : (count ?? 0)
}

/** "current" (default) = active and disabled; deleted organisations only when asked for. */
export type OrgListFilter = "current" | "all" | OrgStatus

export function parseOrgListFilter(raw: string | null): OrgListFilter {
  return raw === "all" || raw === "active" || raw === "disabled" || raw === "deleted" ? raw : "current"
}

export async function listOrganizations(admin: Admin, filter: OrgListFilter = "current"): Promise<PlatformOrg[]> {
  let q = admin
    .from("org")
    .select("id, org_name, admin, city, time_zone, service_model, status, status_reason, created_at")
    .order("org_name", { ascending: true })
  if (filter === "current") q = q.neq("status", "deleted")
  else if (filter !== "all") q = q.eq("status", filter)
  const { data: orgs, error } = await q
  if (error) throw new Error(error.message)

  const rows = (orgs ?? []) as {
    id: number
    org_name: string | null
    admin: string | null
    city: string | null
    time_zone: string | null
    service_model: OrgServiceModel | null
    status: OrgStatus | null
    status_reason: string | null
    created_at: string
  }[]
  const ownerIds = rows.map((o) => o.admin).filter((u): u is string => !!u)
  const { data: owners } = ownerIds.length
    ? await admin.from("users").select("uuid, name, email").in("uuid", ownerIds)
    : { data: [] }
  const ownerBy = new Map((owners ?? []).map((u) => [u.uuid, u]))
  const today = todayIsoInZone(PLATFORM_ZONE)

  return Promise.all(
    rows.map(async (o) => {
      const [drivers, passengers, tripsToday, tripsUpcoming] = await Promise.all([
        countRows(admin.from("drivers").select("id", { count: "exact", head: true }).eq("org_id", o.id)),
        countRows(admin.from("passengers").select("id", { count: "exact", head: true }).eq("org_id", o.id)),
        countRows(
          admin.from("trips").select("id", { count: "exact", head: true }).eq("org_id", o.id).eq("appointment_date", today)
        ),
        countRows(
          admin
            .from("trips")
            .select("id", { count: "exact", head: true })
            .eq("org_id", o.id)
            .gt("appointment_date", today)
            .neq("trip_status", "cancelled")
        ),
      ])
      const owner = o.admin ? ownerBy.get(o.admin) : undefined
      return {
        id: o.id,
        name: o.org_name ?? `Organisation #${o.id}`,
        serviceModel: o.service_model ?? "portal_only",
        status: o.status ?? "active",
        statusReason: o.status_reason,
        city: o.city,
        timeZone: o.time_zone,
        createdAt: o.created_at,
        owner: owner ? { name: owner.name, email: owner.email } : null,
        counts: { drivers, passengers, tripsToday, tripsUpcoming },
      }
    })
  )
}

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Enter the organisation's name").max(120),
  serviceModel: z.enum(["managed", "portal_only"]).default("portal_only"),
  city: z.string().trim().max(80).nullable().optional(),
  timeZone: z.string().trim().max(64).nullable().optional(),
  owner: z.object({
    name: z.string().trim().min(1, "Enter the owner's name").max(120),
    email: z.string().trim().email("Enter a valid owner email"),
    mobile: z.string().trim().max(20).nullable().optional(),
  }),
})

export type CreateOrganizationResult =
  | { ok: true; org: { id: number; name: string }; owner: { email: string; temporaryPassword: string } }
  | { ok: false; error: string }

/**
 * The organisation row, then its owner's sign-in (users + desktop rows, first-login password change),
 * then `org.admin` pointing at the owner. Any failure undoes what was created, so there is never an
 * organisation without an owner or an owner without a profile.
 */
export async function createOrganizationWithOwner(admin: Admin, input: unknown): Promise<CreateOrganizationResult> {
  const parsed = createOrganizationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." }
  const v = parsed.data

  const { data: org, error: orgError } = await admin
    .from("org")
    .insert({
      org_name: v.name,
      service_model: v.serviceModel,
      city: v.city || null,
      time_zone: v.timeZone || PLATFORM_ZONE,
    } as never)
    .select("id, org_name")
    .single()
  if (orgError || !org) return { ok: false, error: orgError?.message ?? "Could not create the organisation." }
  const orgId = (org as { id: number }).id

  const account = await createAccountWithProfile(admin, {
    email: v.owner.email,
    userData: {
      name: v.owner.name,
      mobile: v.owner.mobile || null,
      user_type: "desktop",
      org_id: orgId,
      is_active: true,
    },
    profileTable: "desktop",
    profileData: { org_id: orgId, full_dispatch: true, full_driver: true, full_vehicle: true, full_passenger: true },
    mustChangePassword: true,
  })
  if (!account.ok) {
    await admin.from("org").delete().eq("id", orgId)
    return { ok: false, error: account.error }
  }

  const { error: ownerError } = await admin.from("org").update({ admin: account.uuid } as never).eq("id", orgId)
  if (ownerError) {
    await admin.from("desktop").delete().eq("uuid", account.uuid)
    await admin.from("users").delete().eq("uuid", account.uuid)
    await admin.auth.admin.deleteUser(account.uuid)
    await admin.from("org").delete().eq("id", orgId)
    return { ok: false, error: ownerError.message }
  }

  return {
    ok: true,
    org: { id: orgId, name: v.name },
    owner: { email: account.email, temporaryPassword: account.password },
  }
}

export async function organizationExists(admin: Admin, orgId: number): Promise<boolean> {
  return (await organizationStatus(admin, orgId)) !== null
}

/** The organisation's status, or null when there is no such organisation. */
export async function organizationStatus(admin: Admin, orgId: number): Promise<OrgStatus | null> {
  const { data } = await admin.from("org").select("id, status").eq("id", orgId).maybeSingle()
  return data ? ((data as { status?: OrgStatus | null }).status ?? "active") : null
}

export const NOT_ACTIVE_MESSAGE = "This organisation is disabled or deleted. Enable it before adding passengers or trips."

// ------------------------------------------------------------------ people

export type PlatformPerson = { id: number; name: string | null; mobile: string | null; isActive: boolean }

async function namesByUuid(admin: Admin, uuids: (string | null)[]) {
  const ids = uuids.filter((u): u is string => !!u)
  const { data } = ids.length ? await admin.from("users").select("uuid, name, mobile").in("uuid", ids) : { data: [] }
  return new Map((data ?? []).map((u) => [u.uuid as string, u]))
}

export async function listOrgPassengers(admin: Admin, orgId: number): Promise<PlatformPerson[]> {
  const { data, error } = await admin
    .from("passengers")
    .select("id, uuid, is_active")
    .eq("org_id", orgId)
    .order("id", { ascending: true })
    .limit(1000)
  if (error) throw new Error(error.message)
  const users = await namesByUuid(admin, (data ?? []).map((p) => p.uuid))
  return (data ?? []).map((p) => ({
    id: p.id,
    name: (p.uuid && users.get(p.uuid)?.name) || null,
    mobile: (p.uuid && users.get(p.uuid)?.mobile) || null,
    isActive: p.is_active !== false,
  }))
}

export async function listOrgDrivers(admin: Admin, orgId: number): Promise<PlatformPerson[]> {
  const { data, error } = await admin
    .from("drivers")
    .select("id, uuid, is_inactive")
    .eq("org_id", orgId)
    .order("id", { ascending: true })
    .limit(1000)
  if (error) throw new Error(error.message)
  const users = await namesByUuid(admin, (data ?? []).map((d) => d.uuid))
  return (data ?? []).map((d) => ({
    id: d.id,
    name: (d.uuid && users.get(d.uuid)?.name) || null,
    mobile: (d.uuid && users.get(d.uuid)?.mobile) || null,
    isActive: d.is_inactive !== true,
  }))
}

// ------------------------------------------------------------------ trips

const TRIP_STATUSES: TripStatus[] = ["pending", "started", "pickedUp", "dropping", "droppedOff", "completed", "cancelled"]

export type PlatformTrip = {
  id: number
  orgId: number
  orgName: string
  tripNumber: string | null
  date: string | null
  time: string | null
  status: TripStatus
  tripType: string | null
  pickup: string
  dropoff: string
  passenger: string | null
  driver: string | null
}

function addressText(a: unknown): string {
  if (!a || typeof a !== "object") return ""
  const r = a as Record<string, unknown>
  return [r.street, r.city, [r.state, r.zipcode].filter(Boolean).join(" ")]
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean)
    .join(", ")
}

export type TripFilters = { from: string; to: string; orgId?: number; status?: TripStatus; limit: number; offset: number }

export function parseTripFilters(sp: URLSearchParams): TripFilters {
  const today = todayIsoInZone(PLATFORM_ZONE)
  const from = isValidDateString(sp.get("from")) ? (sp.get("from") as string) : today
  const toRaw = sp.get("to")
  const to = isValidDateString(toRaw) && (toRaw as string) >= from ? (toRaw as string) : from
  const orgId = Number(sp.get("orgId")) || undefined
  const statusRaw = sp.get("status") as TripStatus | null
  const status = statusRaw && TRIP_STATUSES.includes(statusRaw) ? statusRaw : undefined
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit")) || 100))
  const offset = Math.max(0, Number(sp.get("offset")) || 0)
  return { from, to, orgId, status, limit, offset }
}

export async function listTrips(admin: Admin, f: TripFilters): Promise<{ items: PlatformTrip[]; total: number }> {
  let q = admin
    .from("trips")
    .select(
      "id, org_id, trip_number, appointment_date, trip_time_only, trip_status, trip_type, pick_up_address, drop_off_address, passenger_id, driver_id",
      { count: "exact" }
    )
    .gte("appointment_date", f.from)
    .lte("appointment_date", f.to)
    .order("appointment_date", { ascending: true })
    .order("trip_time_only", { ascending: true })
    .range(f.offset, f.offset + f.limit - 1)
  if (f.orgId) q = q.eq("org_id", f.orgId)
  if (f.status) q = q.eq("trip_status", f.status)

  const { data, count, error } = await q
  if (error) throw new Error(error.message)
  const trips = (data ?? []) as {
    id: number
    org_id: number | null
    trip_number: string | null
    appointment_date: string | null
    trip_time_only: string | null
    trip_status: TripStatus | null
    trip_type: string | null
    pick_up_address: unknown
    drop_off_address: unknown
    passenger_id: number | null
    driver_id: number | null
  }[]

  const ids = <T,>(xs: (T | null)[]) => [...new Set(xs.filter((x): x is T => x != null))]
  const orgIds = ids(trips.map((t) => t.org_id))
  const passengerIds = ids(trips.map((t) => t.passenger_id))
  const driverIds = ids(trips.map((t) => t.driver_id))
  const [orgs, passengers, drivers] = await Promise.all([
    orgIds.length ? admin.from("org").select("id, org_name").in("id", orgIds) : Promise.resolve({ data: [] }),
    passengerIds.length ? admin.from("passengers").select("id, uuid").in("id", passengerIds) : Promise.resolve({ data: [] }),
    driverIds.length ? admin.from("drivers").select("id, uuid").in("id", driverIds) : Promise.resolve({ data: [] }),
  ])
  const people = await namesByUuid(admin, [
    ...((passengers.data ?? []) as { uuid: string | null }[]).map((p) => p.uuid),
    ...((drivers.data ?? []) as { uuid: string | null }[]).map((d) => d.uuid),
  ])
  const orgName = new Map(((orgs.data ?? []) as { id: number; org_name: string | null }[]).map((o) => [o.id, o.org_name]))
  const nameOf = (rows: { id: number; uuid: string | null }[]) =>
    new Map(rows.map((r) => [r.id, (r.uuid && people.get(r.uuid)?.name) || null]))
  const passengerName = nameOf((passengers.data ?? []) as { id: number; uuid: string | null }[])
  const driverName = nameOf((drivers.data ?? []) as { id: number; uuid: string | null }[])

  return {
    total: count ?? trips.length,
    items: trips.map((t) => ({
      id: t.id,
      orgId: t.org_id ?? 0,
      orgName: (t.org_id && orgName.get(t.org_id)) || `Organisation #${t.org_id ?? "?"}`,
      tripNumber: t.trip_number,
      date: t.appointment_date,
      time: t.trip_time_only ? t.trip_time_only.slice(0, 5) : null,
      status: t.trip_status ?? "pending",
      tripType: t.trip_type,
      pickup: addressText(t.pick_up_address),
      dropoff: addressText(t.drop_off_address),
      passenger: t.passenger_id ? (passengerName.get(t.passenger_id) ?? null) : null,
      driver: t.driver_id ? (driverName.get(t.driver_id) ?? null) : null,
    })),
  }
}

export type CreatePlatformTripResult =
  | { ok: true; id: number; tripNumber: string; date: string }
  | { ok: false; error: string; status?: number }

/** Books a trip in any organisation, with the same validation and row shape as the portal's form. */
export async function createTripForOrg(
  admin: Admin,
  orgId: number,
  input: unknown,
  actor: { email: string | null }
): Promise<CreatePlatformTripResult> {
  const status = await organizationStatus(admin, orgId)
  if (!status) return { ok: false, error: "Organisation not found.", status: 404 }
  if (status !== "active") return { ok: false, error: NOT_ACTIVE_MESSAGE, status: 409 }
  const parsed = createTripSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the trip details." }
  const v = parsed.data

  const [{ data: passenger }, { data: driver }] = await Promise.all([
    admin.from("passengers").select("id, is_active").eq("org_id", orgId).eq("id", v.passengerId).maybeSingle(),
    v.driverId
      ? admin.from("drivers").select("id, is_inactive").eq("org_id", orgId).eq("id", v.driverId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (!passenger) return { ok: false, error: "Passenger not found in that organisation." }
  if (passenger.is_active === false) return { ok: false, error: "That passenger is disabled." }
  if (v.driverId && !driver) return { ok: false, error: "Driver not found in that organisation." }
  if (driver?.is_inactive) return { ok: false, error: "That driver is inactive." }

  const row = buildTripInsert(orgId, v)
  const { data, error } = await admin
    .from("trips")
    .insert(row as never)
    .select("id, trip_number, appointment_date")
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? "Could not create the trip." }
  const created = data as { id: number; trip_number: string | null; appointment_date: string | null }

  await recordTripEvent(admin, {
    orgId,
    tripId: created.id,
    action: "created",
    userId: null,
    actorName: actor.email ? `ByPass console (${actor.email})` : "ByPass console",
    source: "platform",
  })
  return { ok: true, id: created.id, tripNumber: created.trip_number ?? row.trip_number, date: created.appointment_date ?? v.tripDate }
}
