import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { sendPasswordResetCode } from "@/lib/auth/password-reset"
import { hasVerifiedTotp } from "@/lib/auth/mfa"
import { MUST_CHANGE_PASSWORD_KEY } from "@/lib/auth/password-policy"
import { temporaryPassword } from "@/lib/auth/temporary-password"
import type { Database, OrgServiceModel, OrgStatus, UserType } from "@/lib/supabase/database.types"

/**
 * Running an organisation from the ByPass root console: rename it, disable or soft-delete it (and
 * undo that), erase it for good, and reset its people's passwords. Every function takes the
 * service-role client from authenticatePlatformRequest; every change is written to platform_audit_log.
 */

type Admin = SupabaseClient<Database>
export type Actor = { authUserId: string; email: string | null }

/** app_metadata key on accounts banned because their organisation was disabled or deleted. */
const ORG_BLOCKED_KEY = "org_blocked"
/** Supabase Auth's longest practical ban (100 years). */
const BAN_FOREVER = "876000h"

export async function logPlatformAction(
  admin: Admin,
  actor: Actor,
  orgId: number | null,
  action: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  const { error } = await admin
    .from("platform_audit_log")
    .insert({ actor_user_id: actor.authUserId, actor_email: actor.email, org_id: orgId, action, details } as never)
  // The change itself already happened; a missing log line must not undo or hide it.
  if (error) console.error("platform_audit_log insert failed", error.message)
}

// ------------------------------------------------------------------ reading

export type OrgUser = {
  uuid: string | null
  id: number
  name: string | null
  email: string | null
  mobile: string | null
  userType: UserType | null
  isActive: boolean
  isOwner: boolean
  /** Two-step sign-in on? Portal staff only; null for others or when Supabase Auth didn't answer. */
  twoStep: boolean | null
}

export type OrgDetail = {
  id: number
  name: string
  status: OrgStatus
  statusReason: string | null
  statusChangedAt: string | null
  deletedAt: string | null
  serviceModel: OrgServiceModel
  city: string | null
  timeZone: string | null
  createdAt: string
  ownerUuid: string | null
}

type OrgRowLite = {
  id: number
  org_name: string | null
  admin: string | null
  status?: OrgStatus | null
  status_reason?: string | null
  status_changed_at?: string | null
  deleted_at?: string | null
  service_model?: OrgServiceModel | null
  city?: string | null
  time_zone?: string | null
  created_at: string
}

const ORG_COLUMNS =
  "id, org_name, admin, status, status_reason, status_changed_at, deleted_at, service_model, city, time_zone, created_at"

function toDetail(o: OrgRowLite): OrgDetail {
  return {
    id: o.id,
    name: o.org_name ?? `Organisation #${o.id}`,
    status: o.status ?? "active",
    statusReason: o.status_reason ?? null,
    statusChangedAt: o.status_changed_at ?? null,
    deletedAt: o.deleted_at ?? null,
    serviceModel: o.service_model ?? "portal_only",
    city: o.city ?? null,
    timeZone: o.time_zone ?? null,
    createdAt: o.created_at,
    ownerUuid: o.admin,
  }
}

export async function getOrganization(admin: Admin, orgId: number): Promise<OrgDetail | null> {
  const { data, error } = await admin.from("org").select(ORG_COLUMNS).eq("id", orgId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toDetail(data as unknown as OrgRowLite) : null
}

export async function listOrgUsers(admin: Admin, orgId: number, ownerUuid: string | null): Promise<OrgUser[]> {
  const { data, error } = await admin
    .from("users")
    .select("id, uuid, name, email, mobile, user_type, is_active")
    .eq("org_id", orgId)
    .order("user_type", { ascending: true })
    .order("name", { ascending: true })
    .limit(2000)
  if (error) throw new Error(error.message)
  const twoStep = new Map<string, boolean>()
  await Promise.all(
    (data ?? [])
      .filter((u) => u.user_type === "desktop" && u.uuid)
      .map(async (u) => {
        const { data: factors, error: factorError } = await admin.auth.admin.mfa.listFactors({ userId: u.uuid! })
        if (!factorError) twoStep.set(u.uuid!, hasVerifiedTotp(factors?.factors))
      })
  )
  return (data ?? []).map((u) => ({
    uuid: u.uuid,
    id: u.id,
    name: u.name,
    email: u.email,
    mobile: u.mobile,
    userType: u.user_type,
    isActive: u.is_active !== false,
    isOwner: !!ownerUuid && u.uuid === ownerUuid,
    twoStep: u.uuid && twoStep.has(u.uuid) ? twoStep.get(u.uuid)! : null,
  }))
}

export async function listAudit(admin: Admin, orgId: number | null, limit = 50) {
  let q = admin
    .from("platform_audit_log")
    .select("id, created_at, actor_email, org_id, action, details")
    .order("created_at", { ascending: false })
    .limit(Math.min(200, Math.max(1, limit)))
  if (orgId) q = q.eq("org_id", orgId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    actorEmail: r.actor_email,
    orgId: r.org_id,
    action: r.action,
    details: r.details ?? {},
  }))
}

// ------------------------------------------------------------------ rename and details

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-IN", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2, "Enter the organisation's name").max(120).optional(),
    city: z.string().trim().max(80).nullable().optional(),
    timeZone: z.string().trim().max(64).refine(isTimeZone, "Unknown time zone").optional(),
    serviceModel: z.enum(["managed", "portal_only"]).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to change.")

export type MutationResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string; status?: number }

export async function updateOrganization(
  admin: Admin,
  orgId: number,
  input: unknown,
  actor: Actor
): Promise<MutationResult<OrgDetail>> {
  const parsed = updateOrganizationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." }
  const before = await getOrganization(admin, orgId)
  if (!before) return { ok: false, error: "Organisation not found.", status: 404 }

  const v = parsed.data
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (v.name !== undefined) patch.org_name = v.name
  if (v.city !== undefined) patch.city = v.city || null
  if (v.timeZone !== undefined) patch.time_zone = v.timeZone
  if (v.serviceModel !== undefined) patch.service_model = v.serviceModel

  const { data, error } = await admin.from("org").update(patch as never).eq("id", orgId).select(ORG_COLUMNS).single()
  if (error || !data) return { ok: false, error: error?.message ?? "Could not save." }
  const after = toDetail(data as unknown as OrgRowLite)

  const changes: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of ["name", "city", "timeZone", "serviceModel"] as const) {
    if (v[key] !== undefined && before[key] !== after[key]) changes[key] = { from: before[key], to: after[key] }
  }
  if (Object.keys(changes).length) await logPlatformAction(admin, actor, orgId, "org.updated", changes)
  return { ok: true, data: after }
}

// ------------------------------------------------------------------ disable, delete, restore

export type OrgStatusAction = "disable" | "enable" | "delete" | "restore"

const TRANSITIONS: Record<OrgStatusAction, { from: OrgStatus[]; to: OrgStatus }> = {
  disable: { from: ["active"], to: "disabled" },
  enable: { from: ["disabled"], to: "active" },
  delete: { from: ["active", "disabled"], to: "deleted" },
  restore: { from: ["deleted"], to: "active" },
}

export const orgStatusSchema = z.object({
  action: z.enum(["disable", "enable", "delete", "restore"]),
  reason: z.string().trim().max(500).optional(),
})

async function platformAdminIds(admin: Admin): Promise<Set<string>> {
  const { data } = await admin.from("platform_admins").select("user_id")
  return new Set((data ?? []).map((r) => r.user_id))
}

async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<boolean>): Promise<number> {
  let failed = 0
  for (let i = 0; i < items.length; i += size) {
    const results = await Promise.all(items.slice(i, i + size).map((item) => run(item).catch(() => false)))
    failed += results.filter((ok) => !ok).length
  }
  return failed
}

/**
 * Blocks (or lets back in) every sign-in of the organisation at Supabase Auth, so the apps that
 * talk to Supabase directly are covered as well as the portal. Only accounts this blocked are
 * unblocked later; platform admins are never touched.
 */
async function setOrgSignIns(admin: Admin, orgId: number, blocked: boolean): Promise<{ total: number; failed: number }> {
  const [{ data, error }, admins] = await Promise.all([
    admin.from("users").select("uuid").eq("org_id", orgId).not("uuid", "is", null).limit(5000),
    platformAdminIds(admin),
  ])
  if (error) throw new Error(error.message)
  const uuids = [...new Set((data ?? []).map((u) => u.uuid as string))].filter((u) => !admins.has(u))

  const failed = await inBatches(uuids, 8, async (uuid) => {
    if (blocked) {
      const { error: banError } = await admin.auth.admin.updateUserById(uuid, {
        ban_duration: BAN_FOREVER,
        app_metadata: { [ORG_BLOCKED_KEY]: true },
      })
      // The account may already be gone from Auth: nothing left to block.
      return !banError || banError.status === 404
    }
    const { data: found, error: getError } = await admin.auth.admin.getUserById(uuid)
    if (getError) return getError.status === 404
    if (found.user.app_metadata?.[ORG_BLOCKED_KEY] !== true) return true
    const { error: unbanError } = await admin.auth.admin.updateUserById(uuid, {
      ban_duration: "none",
      app_metadata: { [ORG_BLOCKED_KEY]: null },
    })
    return !unbanError
  })
  return { total: uuids.length, failed }
}

export async function changeOrganizationStatus(
  admin: Admin,
  orgId: number,
  input: unknown,
  actor: Actor
): Promise<MutationResult<{ org: OrgDetail; accounts: { total: number; failed: number } }>> {
  const parsed = orgStatusSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Unknown action." }
  const { action, reason } = parsed.data
  const org = await getOrganization(admin, orgId)
  if (!org) return { ok: false, error: "Organisation not found.", status: 404 }
  const rule = TRANSITIONS[action]
  if (!rule.from.includes(org.status)) {
    return { ok: false, error: `This organisation is ${org.status}; it can't be changed with "${action}".`, status: 409 }
  }

  const now = new Date().toISOString()
  const blocking = rule.to !== "active"
  // The portal checks the status on every request, so it is written first when blocking (access
  // closes at once) and last when unblocking (nobody gets in before their account is unbanned).
  const writeStatus = () =>
    admin
      .from("org")
      .update({
        status: rule.to,
        status_reason: blocking ? reason || null : null,
        status_changed_at: now,
        deleted_at: rule.to === "deleted" ? now : null,
        updated_at: now,
      } as never)
      .eq("id", orgId)
      .eq("status", org.status)
      .select(ORG_COLUMNS)
      .maybeSingle()

  let accounts = { total: 0, failed: 0 }
  let row: OrgRowLite | null = null
  if (blocking) {
    const { data, error } = await writeStatus()
    if (error) return { ok: false, error: error.message }
    if (!data) return { ok: false, error: "Someone else changed this organisation just now. Reload and try again.", status: 409 }
    row = data as unknown as OrgRowLite
    // Disabled -> deleted: its accounts are blocked already.
    if (org.status === "active") accounts = await setOrgSignIns(admin, orgId, true)
  } else {
    accounts = await setOrgSignIns(admin, orgId, false)
    const { data, error } = await writeStatus()
    if (error) return { ok: false, error: error.message }
    if (!data) return { ok: false, error: "Someone else changed this organisation just now. Reload and try again.", status: 409 }
    row = data as unknown as OrgRowLite
  }

  await logPlatformAction(admin, actor, orgId, `org.${action}`, {
    from: org.status,
    to: rule.to,
    reason: reason || null,
    accounts,
  })
  return { ok: true, data: { org: toDetail(row), accounts } }
}

/**
 * Erases a soft-deleted organisation: all of its rows (platform_purge_org, one transaction), then
 * its people's sign-ins. Needs the exact organisation name as confirmation.
 */
export async function eraseOrganization(
  admin: Admin,
  orgId: number,
  input: unknown,
  actor: Actor
): Promise<MutationResult<{ erased: true; accountsRemoved: number; accountsFailed: number }>> {
  const confirmName = z.object({ confirmName: z.string() }).safeParse(input)
  if (!confirmName.success) return { ok: false, error: "Type the organisation's name to confirm." }
  const org = await getOrganization(admin, orgId)
  if (!org) return { ok: false, error: "Organisation not found.", status: 404 }
  if (org.status !== "deleted") return { ok: false, error: "Delete the organisation first; only a deleted organisation can be erased.", status: 409 }
  if (confirmName.data.confirmName.trim() !== org.name) return { ok: false, error: "The name you typed doesn't match." }

  const { data, error } = await admin.rpc("platform_purge_org" as never, { p_org_id: orgId } as never)
  if (error) return { ok: false, error: `Nothing was erased: ${error.message}` }
  const uuids = ((data as string[] | null) ?? []).filter(Boolean)

  const failed = await inBatches(uuids, 8, async (uuid) => {
    const { error: deleteError } = await admin.auth.admin.deleteUser(uuid)
    return !deleteError || deleteError.status === 404
  })
  await logPlatformAction(admin, actor, orgId, "org.erased", {
    name: org.name,
    accountsRemoved: uuids.length - failed,
    accountsFailed: failed,
  })
  return { ok: true, data: { erased: true, accountsRemoved: uuids.length - failed, accountsFailed: failed } }
}

// ------------------------------------------------------------------ passwords

export const passwordActionSchema = z.object({ mode: z.enum(["temporary", "email"]) })

export async function resetOrgUserPassword(
  admin: Admin,
  orgId: number,
  userUuid: string,
  input: unknown,
  actor: Actor
): Promise<MutationResult<{ mode: "temporary"; email: string | null; temporaryPassword: string } | { mode: "email"; email: string }>> {
  const parsed = passwordActionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Choose a temporary password or an emailed code." }
  const { data: user, error } = await admin
    .from("users")
    .select("uuid, email, user_type, name")
    .eq("org_id", orgId)
    .eq("uuid", userUuid)
    .maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!user?.uuid) return { ok: false, error: "That person isn't in this organisation.", status: 404 }
  if ((await platformAdminIds(admin)).has(user.uuid)) {
    return { ok: false, error: "Platform admins change their own password in the console.", status: 403 }
  }

  if (parsed.data.mode === "temporary") {
    const password = temporaryPassword()
    const { error: updateError } = await admin.auth.admin.updateUserById(user.uuid, {
      password,
      app_metadata: { [MUST_CHANGE_PASSWORD_KEY]: true },
    })
    if (updateError) return { ok: false, error: updateError.message }
    await logPlatformAction(admin, actor, orgId, "user.temporary_password", { user: user.uuid, name: user.name })
    return { ok: true, data: { mode: "temporary", email: user.email, temporaryPassword: password } }
  }

  if (!user.email) return { ok: false, error: "This person has no email address." }
  const audience = user.user_type === "desktop" ? "portal" : user.user_type === "driver" ? "driver" : null
  if (!audience) return { ok: false, error: "Emailed codes work for portal staff and drivers. Set a temporary password instead." }
  const sent = await sendPasswordResetCode(user.email.trim().toLowerCase(), audience)
  if (!sent.ok) return { ok: false, error: sent.error }
  await logPlatformAction(admin, actor, orgId, "user.reset_code_sent", { user: user.uuid, name: user.name })
  return { ok: true, data: { mode: "email", email: user.email } }
}

/**
 * Removes a person's authenticator app (lost or replaced phone). They sign in with their password and,
 * if two-step sign-in is required for them (owners), set it up again. Platform admins are never reset here.
 */
export async function resetOrgUserTwoStep(
  admin: Admin,
  orgId: number,
  userUuid: string,
  actor: Actor
): Promise<MutationResult<{ removed: number }>> {
  const { data: user, error } = await admin.from("users").select("uuid, name").eq("org_id", orgId).eq("uuid", userUuid).maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!user?.uuid) return { ok: false, error: "That person isn't in this organisation.", status: 404 }
  if ((await platformAdminIds(admin)).has(user.uuid)) {
    return { ok: false, error: "Platform admins' two-step sign-in is reset in the Supabase dashboard.", status: 403 }
  }
  const { data: factors, error: listError } = await admin.auth.admin.mfa.listFactors({ userId: user.uuid })
  if (listError) return { ok: false, error: listError.message }
  let removed = 0
  for (const f of factors?.factors ?? []) {
    const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({ userId: user.uuid, id: f.id })
    if (deleteError) return { ok: false, error: deleteError.message }
    removed++
  }
  if (removed === 0) return { ok: false, error: "This person has no authenticator app to reset." }
  await logPlatformAction(admin, actor, orgId, "user.two_step_reset", { user: user.uuid, name: user.name })
  return { ok: true, data: { removed } }
}
