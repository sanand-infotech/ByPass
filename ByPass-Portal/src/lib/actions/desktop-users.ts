"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { createAccountWithProfile } from "@/lib/actions/create-driver-account"
import { inviteUser } from "@/lib/actions/invite-user"
import { legacyFlagsFor, normalizeAccess, type AccessMap } from "@/lib/auth/access"
import { getCurrentUserResult } from "@/lib/auth/current-user"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { describeDbError } from "@/lib/api/db-errors"

// Team members' per-feature access is stored in desktop.access (JSON). The four legacy desktop.full_*
// switches are written alongside it, because the driver/mobile API and older code still read them.
const accessSchema = z.record(z.string(), z.enum(["none", "view", "edit"]))

/** Saves desktop.access; a database without the column yet (migration pending) keeps just the switches. */
async function saveAccessColumn(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: number,
  match: { id?: number; uuid?: string },
  access: AccessMap
): Promise<string | null> {
  let q = supabase.from("desktop").update({ access }).eq("org_id", orgId)
  if (match.id) q = q.eq("id", match.id)
  if (match.uuid) q = q.eq("uuid", match.uuid)
  const { error } = await q
  if (!error || missingColumn(error) === "access") return null
  return describeDbError(error).message
}

const createDesktopUserSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required"),
  lastName: z.string().trim().min(1, "Last name is required"),
  email: z.string().trim().toLowerCase().email("Valid email required"),
  mobile: z.string().trim().optional().default(""),
  clientCode: z.string().trim().optional().default(""),
  comment: z.string().trim().optional().default(""),
  access: accessSchema,
})

const updateDesktopUserSchema = z.object({
  id: z.number().int().positive(),
  uuid: z.string().min(1),
  clientCode: z.string().trim().optional().default(""),
  comment: z.string().trim().optional().default(""),
  isActive: z.boolean(),
  access: accessSchema,
})

export async function createDesktopUser(
  raw: z.input<typeof createDesktopUserSchema>
): Promise<
  { ok: true; email: string; password: string; mustChangePassword: boolean } | { ok: false; error: string }
> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId || !auth.user.isOrgAdmin) {
    return { ok: false, error: "Only the organization owner can add team members." }
  }

  const parsed = createDesktopUserSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  }

  const v = parsed.data
  const name = `${v.firstName} ${v.lastName}`.trim()
  const access = normalizeAccess(v.access)
  const flags = legacyFlagsFor(access)

  const userData = {
    name,
    email: v.email,
    mobile: v.mobile || null,
    user_type: "desktop",
    org_id: auth.user.orgId,
    is_active: true,
  }
  const desktopData = {
    org_id: auth.user.orgId,
    client_code: v.clientCode || null,
    comment: v.comment || null,
    full_dispatch: flags.fullDispatch,
    full_driver: flags.fullDriver,
    full_vehicle: flags.fullVehicle,
    full_passenger: flags.fullPassenger,
  }

  let email: string
  let password: string
  let mustChangePassword = false
  const admin = createAdminClient()
  if (admin) {
    // Sign-in, users row and desktop row (with the access levels) created together, undone on any failure.
    const created = await createAccountWithProfile(admin, {
      email: v.email,
      userData,
      profileTable: "desktop",
      profileData: { ...desktopData, access },
      optionalProfileColumns: ["access"],
      mustChangePassword: true,
    })
    if (!created.ok) return created
    email = created.email
    password = created.password
    mustChangePassword = true
  } else {
    // Without the service key: the legacy Edge Function, then make sure it really made the profile.
    const invited = await inviteUser({ userData, desktopTable: desktopData })
    if (!invited.ok) return { ok: false, error: invited.error }
    email = invited.email ?? v.email
    password = invited.pass ?? ""

    const supabase = await createClient()
    const { data: users } = await supabase
      .from("users")
      .select("uuid")
      .eq("email", email)
      .eq("org_id", auth.user.orgId)
      .limit(1)
    const uuid = users?.[0]?.uuid
    const { data: desk } = uuid
      ? await supabase.from("desktop").select("id").eq("uuid", uuid).eq("org_id", auth.user.orgId).limit(1)
      : { data: null }
    if (!uuid || !desk?.length) {
      return {
        ok: false,
        error:
          "The sign-in was created but the team member's profile wasn't. Ask support to finish setting up this account before they sign in.",
      }
    }
    const accessError = await saveAccessColumn(supabase, auth.user.orgId, { uuid }, access)
    if (accessError) {
      return { ok: false, error: `The login was created, but saving access failed: ${accessError}` }
    }
  }

  revalidatePath("/team")
  return { ok: true, email, password, mustChangePassword }
}

export async function updateDesktopUser(
  raw: z.input<typeof updateDesktopUserSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId || !auth.user.isOrgAdmin) {
    return { ok: false, error: "Only the organization owner can change team members' access." }
  }

  const parsed = updateDesktopUserSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  }

  const v = parsed.data
  const supabase = await createClient()
  const access = normalizeAccess(v.access)
  const flags = legacyFlagsFor(access)

  const [{ error: desktopErr }, { error: userErr }] = await Promise.all([
    supabase
      .from("desktop")
      .update({
        client_code: v.clientCode || null,
        comment: v.comment || null,
        full_dispatch: flags.fullDispatch,
        full_driver: flags.fullDriver,
        full_vehicle: flags.fullVehicle,
        full_passenger: flags.fullPassenger,
      })
      .eq("id", v.id)
      .eq("org_id", auth.user.orgId),
    supabase
      .from("users")
      .update({ is_active: v.isActive })
      .eq("uuid", v.uuid)
      .eq("org_id", auth.user.orgId),
  ])

  if (desktopErr) return { ok: false, error: describeDbError(desktopErr).message }
  if (userErr) return { ok: false, error: describeDbError(userErr).message }

  const accessError = await saveAccessColumn(supabase, auth.user.orgId, { id: v.id }, access)
  if (accessError) return { ok: false, error: accessError }

  revalidatePath("/team")
  return { ok: true }
}

/**
 * Removes a team member's authenticator app (lost or replaced phone). Owner only, for a member of the same
 * organization, never the owner themself. Their next sign-in works with the password alone; they can then
 * set up two-step sign-in again in Settings.
 */
export async function resetTeamMemberTwoStep(raw: { uuid: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getCurrentUserResult()
  if (auth.status !== "ok" || !auth.user.orgId || !auth.user.isOrgAdmin) {
    return { ok: false, error: "Only the organization owner can reset two-step sign-in." }
  }
  const uuid = typeof raw?.uuid === "string" ? raw.uuid : ""
  if (!uuid || uuid === auth.user.uuid) return { ok: false, error: "Choose a team member." }

  const supabase = await createClient()
  const { data: member } = await supabase
    .from("users")
    .select("uuid")
    .eq("uuid", uuid)
    .eq("org_id", auth.user.orgId)
    .eq("user_type", "desktop")
    .maybeSingle()
  if (!member) return { ok: false, error: "That team member isn't in your organization." }

  const admin = createAdminClient()
  if (!admin) return { ok: false, error: "This isn't available right now. Try again later." }
  const { data: factors, error: listError } = await admin.auth.admin.mfa.listFactors({ userId: uuid })
  if (listError) return { ok: false, error: "Couldn't read their sign-in settings. Try again." }
  for (const f of factors?.factors ?? []) {
    const { error } = await admin.auth.admin.mfa.deleteFactor({ userId: uuid, id: f.id })
    if (error) return { ok: false, error: "Couldn't reset two-step sign-in. Try again." }
  }
  revalidatePath("/team")
  return { ok: true }
}
