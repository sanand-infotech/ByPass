import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { friendlyInviteError } from "@/lib/actions/invite-user"
import { MUST_CHANGE_PASSWORD_KEY } from "@/lib/auth/password-policy"
import { temporaryPassword } from "@/lib/auth/temporary-password"
import type { Database } from "@/lib/supabase/database.types"
import { missingColumn } from "@/lib/supabase/optional-columns"
import { describeDbError } from "@/lib/api/db-errors"

export type DriverAccountResult =
  | { ok: true; uuid: string; driverId: number; email: string; password: string }
  | { ok: false; error: string }

export type AccountResult =
  | { ok: true; uuid: string; profileId: number; email: string; password: string }
  | { ok: false; error: string }

/**
 * Creates a sign-in plus its `users` row and its profile row (`drivers` or `desktop`) in one server
 * round trip with the service-role client. Every failure undoes the earlier steps, so a login is never
 * left without a profile (that shows the person "No profile found" when they sign in).
 *
 * The deployed `create_user` Edge Function can't be relied on for this: it calls auth.signUp on its
 * service-role client, which (with auto-confirm on) switches that client to the NEW user's session, so
 * RLS rejects the profile inserts, and it ignores those errors.
 *
 * `optionalProfileColumns` are dropped and the insert retried when the database doesn't have them yet.
 */
export async function createAccountWithProfile(
  admin: SupabaseClient<Database>,
  args: {
    email: string
    userData: Record<string, unknown>
    profileTable: "drivers" | "desktop"
    profileData: Record<string, unknown>
    optionalProfileColumns?: string[]
    mustChangePassword?: boolean
  }
): Promise<AccountResult> {
  const email = args.email.trim().toLowerCase()
  const password = temporaryPassword()

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    ...(args.mustChangePassword ? { app_metadata: { [MUST_CHANGE_PASSWORD_KEY]: true } } : {}),
  })
  if (authError || !created?.user?.id) {
    return { ok: false, error: friendlyInviteError(authError?.message ?? "Couldn't create the sign-in.") }
  }
  const uuid = created.user.id

  const undoAuth = async () => {
    const { error } = await admin.auth.admin.deleteUser(uuid)
    if (error) console.error("Could not remove partially created auth user")
  }

  const { error: userError } = await admin
    .from("users")
    .insert({ ...args.userData, email, uuid } as never)
  if (userError) {
    await undoAuth()
    return { ok: false, error: friendlyInviteError(userError.message) }
  }

  let profileData: Record<string, unknown> = { ...args.profileData, uuid }
  let profile: { id: number } | null = null
  let profileError: { message: string; code?: string } | null = null
  for (let attempt = 0; attempt <= (args.optionalProfileColumns?.length ?? 0); attempt++) {
    const result = await admin
      .from(args.profileTable)
      .insert(profileData as never)
      .select("id")
      .single()
    profile = (result.data as { id: number } | null) ?? null
    profileError = result.error
    const missing = result.error ? missingColumn(result.error) : null
    if (!missing || !args.optionalProfileColumns?.includes(missing) || !(missing in profileData)) break
    const rest = { ...profileData }
    delete rest[missing]
    profileData = rest
  }
  if (profileError || !profile) {
    await admin.from("users").delete().eq("uuid", uuid)
    await undoAuth()
    return { ok: false, error: profileError ? describeDbError(profileError).message : "Couldn't save the profile." }
  }

  return { ok: true, uuid, profileId: profile.id, email, password }
}

/** A driver's sign-in, `users` row and `drivers` row, with the first-login password change flag set. */
export async function createDriverAccount(
  admin: SupabaseClient<Database>,
  args: { email: string; userData: Record<string, unknown>; driverData: Record<string, unknown> }
): Promise<DriverAccountResult> {
  const result = await createAccountWithProfile(admin, {
    email: args.email,
    userData: args.userData,
    profileTable: "drivers",
    profileData: args.driverData,
    mustChangePassword: true,
  })
  if (!result.ok) return result
  return { ok: true, uuid: result.uuid, driverId: result.profileId, email: result.email, password: result.password }
}
