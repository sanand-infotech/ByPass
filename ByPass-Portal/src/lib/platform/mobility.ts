import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { DocumentKind, DocumentRow } from "@/lib/mobility/pilot"
import { describeMobilityError } from "@/lib/mobility/rules"
import type { Actor, MutationResult } from "@/lib/platform/org-admin"
import {
  approvalBlocker,
  restoredRoleStatus,
  type AccountFilters,
  type FareRuleInput,
  type Verification,
} from "@/lib/platform/mobility-rules"
import type { Database } from "@/lib/supabase/database.types"

/**
 * Pilots, passengers and fares for the ByPass root console (Super Admin). Every function takes the service-role
 * client from authenticatePlatformRequest. Changes go through the mobility.admin_* functions, which lock the row,
 * check the state and write mobility.audit_log with the signed-in admin as the actor.
 */

type Admin = SupabaseClient<Database>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m = (admin: Admin) => (admin as unknown as SupabaseClient<any>).schema("mobility")

const DOCUMENTS_BUCKET = "mobility-documents"
/** Long enough to look through an application, short enough not to linger in browser history. */
const SIGNED_URL_SECONDS = 10 * 60

type DbError = { code?: string | null; message?: string | null } | null

function failed<T>(error: DbError, fallback = "Something went wrong."): MutationResult<T> {
  const d = describeMobilityError(error)
  if (d) return { ok: false, error: d.message, status: d.status }
  return { ok: false, error: error?.message || fallback, status: 500 }
}

function fail(error: DbError): never {
  throw new Error(error?.message || "Could not read mobility data.")
}

// ------------------------------------------------------------------ pilots

export type PilotListItem = {
  id: string
  name: string
  mobile: string
  email: string | null
  city: string | null
  verification: Verification
  accountStatus: string
  vehicle: { type: string; registration: string; make: string; model: string } | null
  updatedAt: string
  reviewedAt: string | null
}

async function cityNames(admin: Admin) {
  const { data, error } = await m(admin).from("cities").select("id, name")
  if (error) fail(error)
  return new Map<number, string>((data ?? []).map((c) => [c.id, c.name]))
}

export async function listPilots(admin: Admin, verification: Verification | null): Promise<PilotListItem[]> {
  let q = m(admin)
    .from("pilot_profiles")
    .select("account_id, verification, city_id, active_vehicle_id, updated_at, reviewed_at")
    // The review queue is first come, first served; the other lists show the newest first.
    .order("updated_at", { ascending: verification === "submitted" })
    .limit(200)
  if (verification) q = q.eq("verification", verification)
  const { data: profiles, error } = await q
  if (error) fail(error)
  if (!profiles?.length) return []

  const ids = profiles.map((p) => p.account_id)
  const vehicleIds = profiles.map((p) => p.active_vehicle_id).filter((v): v is number => v !== null)
  const [accounts, vehicles, cities] = await Promise.all([
    m(admin).from("accounts").select("id, name, mobile, email, status").in("id", ids),
    vehicleIds.length
      ? m(admin).from("pilot_vehicles").select("id, vehicle_type, registration, make, model").in("id", vehicleIds)
      : Promise.resolve({ data: [], error: null }),
    cityNames(admin),
  ])
  if (accounts.error) fail(accounts.error)
  if (vehicles.error) fail(vehicles.error)
  const byId = new Map((accounts.data ?? []).map((a) => [a.id, a]))
  const vehicleById = new Map((vehicles.data ?? []).map((v) => [v.id, v]))

  return profiles.map((p) => {
    const a = byId.get(p.account_id)
    const v = p.active_vehicle_id ? vehicleById.get(p.active_vehicle_id) : null
    return {
      id: p.account_id,
      name: a?.name ?? "Unknown",
      mobile: a?.mobile ?? "",
      email: a?.email ?? null,
      city: p.city_id ? (cities.get(p.city_id) ?? null) : null,
      verification: p.verification,
      accountStatus: a?.status ?? "active",
      vehicle: v ? { type: v.vehicle_type, registration: v.registration, make: v.make, model: v.model } : null,
      updatedAt: p.updated_at,
      reviewedAt: p.reviewed_at,
    }
  })
}

export type PilotDocument = {
  id: number
  kind: DocumentKind
  vehicleId: number | null
  status: DocumentRow["status"]
  reviewNote: string | null
  expiresOn: string | null
  uploadedAt: string
  reviewedAt: string | null
  fileType: "image" | "pdf"
  /** Signed, valid for 10 minutes; null if the file is missing from storage. */
  url: string | null
}

export type AuditItem = { id: number; at: string; action: string; actorKind: string; detail: Record<string, unknown> }

export type PilotDetail = PilotListItem & {
  rejectionReason: string | null
  licenceNumber: string | null
  licenceExpiry: string | null
  emergencyName: string | null
  emergencyPhone: string | null
  joinedAt: string
  roles: { role: string; status: string; suspendedReason: string | null }[]
  vehicleDetail: {
    id: number
    type: string
    make: string
    model: string
    colour: string
    registration: string
    seats: number
    parcelCapable: boolean
    status: string
  } | null
  documents: PilotDocument[]
  /** Why Approve is refused right now, or null. */
  approvalBlocker: string | null
  history: AuditItem[]
}

export async function getPilot(admin: Admin, id: string): Promise<PilotDetail | null> {
  const { data: p, error } = await m(admin)
    .from("pilot_profiles")
    .select("account_id, verification, rejection_reason, licence_number, licence_expiry, city_id, active_vehicle_id, updated_at, reviewed_at")
    .eq("account_id", id)
    .maybeSingle()
  if (error) fail(error)
  if (!p) return null

  const [account, roles, vehicle, docs, history, cities] = await Promise.all([
    m(admin).from("accounts").select("name, mobile, email, status, emergency_name, emergency_phone, created_at").eq("id", id).single(),
    m(admin).from("account_roles").select("role, status, suspended_reason").eq("account_id", id),
    p.active_vehicle_id
      ? m(admin)
          .from("pilot_vehicles")
          .select("id, vehicle_type, make, model, colour, registration, seats, parcel_capable, status")
          .eq("id", p.active_vehicle_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    m(admin)
      .from("pilot_documents")
      .select("id, kind, vehicle_id, status, review_note, expires_on, created_at, reviewed_at, storage_path")
      .eq("pilot_id", id)
      .order("created_at", { ascending: true }),
    m(admin)
      .from("audit_log")
      .select("id, at, action, actor_kind, detail")
      .in("entity", ["pilot", "account"])
      .eq("entity_id", id)
      .order("at", { ascending: false })
      .limit(20),
    cityNames(admin),
  ])
  for (const r of [account, roles, vehicle, docs, history]) if (r.error) fail(r.error)

  const rows = docs.data ?? []
  const paths = rows.map((d) => d.storage_path as string)
  const signed = paths.length
    ? await admin.storage.from(DOCUMENTS_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS)
    : { data: [], error: null }
  const urlByPath = new Map((signed.data ?? []).filter((s) => !s.error && s.signedUrl).map((s) => [s.path, s.signedUrl]))

  const documents: PilotDocument[] = rows.map((d) => ({
    id: d.id,
    kind: d.kind,
    vehicleId: d.vehicle_id,
    status: d.status,
    reviewNote: d.review_note,
    expiresOn: d.expires_on,
    uploadedAt: d.created_at,
    reviewedAt: d.reviewed_at,
    fileType: String(d.storage_path).endsWith(".pdf") ? "pdf" : "image",
    url: urlByPath.get(d.storage_path) ?? null,
  }))
  const a = account.data
  const v = vehicle.data
  if (!a) return null

  return {
    id,
    name: a.name,
    mobile: a.mobile,
    email: a.email,
    city: p.city_id ? (cities.get(p.city_id) ?? null) : null,
    verification: p.verification,
    accountStatus: a.status,
    vehicle: v ? { type: v.vehicle_type, registration: v.registration, make: v.make, model: v.model } : null,
    updatedAt: p.updated_at,
    reviewedAt: p.reviewed_at,
    rejectionReason: p.rejection_reason,
    licenceNumber: p.licence_number,
    licenceExpiry: p.licence_expiry,
    emergencyName: a.emergency_name,
    emergencyPhone: a.emergency_phone,
    joinedAt: a.created_at,
    roles: (roles.data ?? []).map((r) => ({ role: r.role, status: r.status, suspendedReason: r.suspended_reason })),
    vehicleDetail: v
      ? {
          id: v.id,
          type: v.vehicle_type,
          make: v.make,
          model: v.model,
          colour: v.colour,
          registration: v.registration,
          seats: v.seats,
          parcelCapable: v.parcel_capable,
          status: v.status,
        }
      : null,
    documents,
    approvalBlocker: approvalBlocker(documents, v?.id ?? null, Boolean(p.licence_number)),
    history: (history.data ?? []).map((h) => ({ id: h.id, at: h.at, action: h.action, actorKind: h.actor_kind, detail: h.detail ?? {} })),
  }
}

export async function reviewPilot(
  admin: Admin,
  actor: Actor,
  id: string,
  decision: { approve: true } | { approve: false; reason: string }
): Promise<MutationResult<PilotDetail>> {
  const before = await getPilot(admin, id)
  if (!before) return { ok: false, error: "Pilot not found.", status: 404 }
  if (before.verification !== "submitted") {
    return { ok: false, error: "Only an application waiting for review can be approved or rejected.", status: 409 }
  }
  if (decision.approve && before.approvalBlocker) return { ok: false, error: before.approvalBlocker, status: 409 }

  const { error } = await m(admin).rpc("admin_review_pilot", {
    p_admin: actor.authUserId,
    p_pilot: id,
    p_approve: decision.approve,
    p_reason: decision.approve ? null : decision.reason,
  })
  if (error) return failed(error)
  const after = await getPilot(admin, id)
  return after ? { ok: true, data: after } : { ok: false, error: "Pilot not found.", status: 404 }
}

export async function reviewDocument(
  admin: Admin,
  actor: Actor,
  documentId: number,
  review: { status: "approved" | "rejected"; note?: string }
): Promise<MutationResult<PilotDetail>> {
  const { data: doc, error: readError } = await m(admin).from("pilot_documents").select("pilot_id").eq("id", documentId).maybeSingle()
  if (readError) return failed(readError)
  if (!doc) return { ok: false, error: "Document not found.", status: 404 }

  const { data: profile } = await m(admin).from("pilot_profiles").select("verification").eq("account_id", doc.pilot_id).single()
  if (profile?.verification !== "submitted") {
    return { ok: false, error: "Documents can be reviewed only while the application is waiting for review.", status: 409 }
  }

  const { error } = await m(admin).rpc("admin_review_document", {
    p_admin: actor.authUserId,
    p_document_id: documentId,
    p_status: review.status,
    p_note: review.note || null,
  })
  if (error) return failed(error)
  const after = await getPilot(admin, doc.pilot_id)
  return after ? { ok: true, data: after } : { ok: false, error: "Pilot not found.", status: 404 }
}

// ------------------------------------------------------------------ accounts

export type AccountListItem = {
  id: string
  name: string
  email: string | null
  mobile: string
  city: string | null
  status: string
  suspendedReason: string | null
  createdAt: string
  roles: { role: string; status: string; suspendedReason: string | null }[]
  pilotVerification: Verification | null
}

async function accountsWithRoles(admin: Admin, accounts: Record<string, unknown>[]): Promise<AccountListItem[]> {
  const ids = accounts.map((a) => a.id as string)
  if (!ids.length) return []
  const [roles, pilots, cities] = await Promise.all([
    m(admin).from("account_roles").select("account_id, role, status, suspended_reason").in("account_id", ids),
    m(admin).from("pilot_profiles").select("account_id, verification").in("account_id", ids),
    cityNames(admin),
  ])
  if (roles.error) fail(roles.error)
  if (pilots.error) fail(pilots.error)
  const verification = new Map((pilots.data ?? []).map((p) => [p.account_id, p.verification as Verification]))
  return accounts.map((a) => ({
    id: a.id as string,
    name: a.name as string,
    email: (a.email as string | null) ?? null,
    mobile: a.mobile as string,
    city: a.city_id ? (cities.get(a.city_id as number) ?? null) : null,
    status: a.status as string,
    suspendedReason: (a.suspended_reason as string | null) ?? null,
    createdAt: a.created_at as string,
    roles: (roles.data ?? [])
      .filter((r) => r.account_id === a.id)
      .map((r) => ({ role: r.role, status: r.status, suspendedReason: r.suspended_reason })),
    pilotVerification: verification.get(a.id as string) ?? null,
  }))
}

const ACCOUNT_COLUMNS = "id, name, email, mobile, city_id, status, suspended_reason, created_at"

export async function listAccounts(admin: Admin, f: AccountFilters): Promise<AccountListItem[]> {
  let q = m(admin).from("accounts").select(ACCOUNT_COLUMNS).neq("status", "deleted").order("created_at", { ascending: false }).limit(200)
  if (f.role) {
    const { data, error } = await m(admin).from("account_roles").select("account_id").eq("role", f.role)
    if (error) fail(error)
    const ids = (data ?? []).map((r) => r.account_id)
    if (!ids.length) return []
    q = q.in("id", ids)
  }
  if (f.status) q = q.eq("status", f.status)
  if (f.q) q = q.or(`name.ilike.*${f.q}*,email.ilike.*${f.q}*,mobile.ilike.*${f.q}*`)
  const { data, error } = await q
  if (error) fail(error)
  return accountsWithRoles(admin, data ?? [])
}

export async function getAccount(admin: Admin, id: string): Promise<(AccountListItem & { history: AuditItem[] }) | null> {
  const { data, error } = await m(admin).from("accounts").select(ACCOUNT_COLUMNS).eq("id", id).maybeSingle()
  if (error) fail(error)
  if (!data) return null
  const [item] = await accountsWithRoles(admin, [data])
  const { data: history } = await m(admin)
    .from("audit_log")
    .select("id, at, action, actor_kind, detail")
    .in("entity", ["pilot", "account"])
    .eq("entity_id", id)
    .order("at", { ascending: false })
    .limit(20)
  return {
    ...item,
    history: (history ?? []).map((h) => ({ id: h.id, at: h.at, action: h.action, actorKind: h.actor_kind, detail: h.detail ?? {} })),
  }
}

/** Suspends a whole account (role omitted) or one role. */
export async function suspendAccount(
  admin: Admin,
  actor: Actor,
  id: string,
  input: { role?: "pilot" | "passenger"; reason: string }
): Promise<MutationResult<AccountListItem>> {
  const { error } = input.role
    ? await m(admin).rpc("admin_set_role_status", {
        p_admin: actor.authUserId,
        p_account: id,
        p_role: input.role,
        p_status: "suspended",
        p_reason: input.reason,
      })
    : await m(admin).rpc("admin_set_account_status", {
        p_admin: actor.authUserId,
        p_account: id,
        p_status: "suspended",
        p_reason: input.reason,
      })
  if (error) return failed(error)
  const after = await getAccount(admin, id)
  return after ? { ok: true, data: after } : { ok: false, error: "Account not found.", status: 404 }
}

/** Lifts a whole-account suspension (role omitted) or one role's. A pilot goes back to pending if not yet approved. */
export async function restoreAccount(
  admin: Admin,
  actor: Actor,
  id: string,
  input: { role?: "pilot" | "passenger" }
): Promise<MutationResult<AccountListItem>> {
  const current = await getAccount(admin, id)
  if (!current) return { ok: false, error: "Account not found.", status: 404 }
  const { error } = input.role
    ? await m(admin).rpc("admin_set_role_status", {
        p_admin: actor.authUserId,
        p_account: id,
        p_role: input.role,
        p_status: restoredRoleStatus(input.role, current.pilotVerification),
        p_reason: null,
      })
    : await m(admin).rpc("admin_set_account_status", { p_admin: actor.authUserId, p_account: id, p_status: "active", p_reason: null })
  if (error) return failed(error)
  const after = await getAccount(admin, id)
  return after ? { ok: true, data: after } : { ok: false, error: "Account not found.", status: 404 }
}

// ------------------------------------------------------------------ fares

export type FareRule = FareRuleInput & { id: number; createdAt: string }
export type City = { id: number; name: string; state: string | null; active: boolean }

export async function listFareRules(admin: Admin): Promise<{ cities: City[]; rules: FareRule[] }> {
  const [cities, rules] = await Promise.all([
    m(admin).from("cities").select("id, name, state, active").order("name"),
    m(admin).from("fare_rules").select("*").eq("active", true).order("city_id").order("vehicle_type").order("service"),
  ])
  if (cities.error) fail(cities.error)
  if (rules.error) fail(rules.error)
  return {
    cities: (cities.data ?? []).map((c) => ({ id: c.id, name: c.name, state: c.state ?? null, active: c.active })),
    rules: (rules.data ?? []).map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      cityId: r.city_id,
      vehicleType: r.vehicle_type,
      service: r.service,
      basePaise: r.base_paise,
      perKmPaise: r.per_km_paise,
      perMinPaise: r.per_min_paise,
      minimumPaise: r.minimum_paise,
      freeWaitMin: r.free_wait_min,
      waitPerMinPaise: r.wait_per_min_paise,
      parcelMediumPaise: r.parcel_medium_paise,
      parcelLargePaise: r.parcel_large_paise,
      parcelMaxKg: r.parcel_max_kg === null ? null : Number(r.parcel_max_kg),
      sharedMaxPerKmPaise: r.shared_max_per_km_paise,
      commissionPct: Number(r.commission_pct),
    })),
  }
}

/** Saves a new version; the old one stays for trips that used it. */
export async function saveFareRule(admin: Admin, actor: Actor, r: FareRuleInput): Promise<MutationResult<{ id: number }>> {
  const { data, error } = await m(admin).rpc("admin_save_fare_rule", {
    p_admin: actor.authUserId,
    p_city_id: r.cityId,
    p_vehicle_type: r.vehicleType,
    p_service: r.service,
    p_base_paise: r.basePaise,
    p_per_km_paise: r.perKmPaise,
    p_per_min_paise: r.perMinPaise,
    p_minimum_paise: r.minimumPaise,
    p_free_wait_min: r.freeWaitMin,
    p_wait_per_min_paise: r.waitPerMinPaise,
    p_parcel_medium_paise: r.parcelMediumPaise,
    p_parcel_large_paise: r.parcelLargePaise,
    p_parcel_max_kg: r.parcelMaxKg,
    p_shared_max_per_km_paise: r.sharedMaxPerKmPaise,
    p_commission_pct: r.commissionPct,
  })
  if (error) return failed(error)
  return { ok: true, data: { id: data as number } }
}
