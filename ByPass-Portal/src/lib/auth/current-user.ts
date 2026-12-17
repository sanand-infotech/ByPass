import "server-only"

import { cache } from "react"
import { redirect } from "next/navigation"

import { resolveAccess, type AccessMap } from "@/lib/auth/access"
import { claimsAal, hasVerifiedTotp, mfaGate } from "@/lib/auth/mfa"
import { mustChangePassword } from "@/lib/auth/password-policy"
import { createAdminClient } from "@/lib/supabase/admin"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import { createClient } from "@/lib/supabase/server"
import type { UserType } from "@/lib/supabase/database.types"

export type CurrentUser = {
  /** users.id (bigint) — not the same as `uuid`. FK target for created_by/paid_by/etc. */
  id: number
  /** auth.users.id, == users.uuid. */
  uuid: string
  email: string | null
  name: string | null
  userType: UserType | null
  isActive: boolean
  orgId: number | null
  org: {
    id: number
    name: string | null
  } | null
  /** `org.admin === uuid` — the single org-admin concept from the Flutter app (extractOrgAdminPermissions). Gates payment settings/profile writes. */
  isOrgAdmin: boolean
  /** Per-section flags from the `desktop` table. Null if no `desktop` row exists yet for this user. */
  permissions: {
    fullPassenger: boolean
    fullVehicle: boolean
    fullDriver: boolean
    fullDispatch: boolean
  } | null
  /** What this user can see and change, per feature. The owner has "edit" everywhere. */
  access: AccessMap
}

export type CurrentUserResult =
  | { status: "unauthenticated" }
  | {
      status: "denied"
      /**
       * must-change-password: signed in with a temporary password; the layout sends them to /set-password.
       * org-disabled: the ByPass root console disabled or deleted their organisation.
       * mfa-setup: an owner without an authenticator app yet; the layout sends them to /mfa/setup.
       * mfa-challenge: the code for this sign-in hasn't been entered; the layout sends them to /mfa.
       */
      reason: "no-profile" | "not-desktop" | "inactive" | "must-change-password" | "org-disabled" | "mfa-setup" | "mfa-challenge"
    }
  | { status: "ok"; user: CurrentUser }

/**
 * Resolves the signed-in desktop console user, distinguishing "not signed
 * in" from "signed in but not allowed to use this console" — the latter
 * mirrors AuthMiddleware's "User role not permitted" screen in the Flutter
 * app (shown to driver/passenger accounts, or a desktop user an admin
 * deactivated), and should show an explanation + sign-out, not a silent
 * bounce to /login.
 *
 * Wrapped in React's `cache()` so every server component / route handler in
 * a single request shares one set of DB round trips instead of each
 * re-querying.
 *
 * Deliberately three plain point-selects instead of one embedded
 * `select('*, org(*), desktop(*)')` query: this project's Database type is
 * hand-authored (no live `supabase gen types` run yet) with empty
 * `Relationships`, so supabase-js can't infer embed cardinality from it.
 * Three small indexed selects keep this fully and simply typed; revisit
 * once generated types with real FK metadata are available.
 *
 * IMPORTANT — there is no row-level security on the core tables (trips,
 * drivers, passengers, vehicles, ...) in this project; see the comment atop
 * routeme/desktopadmin/database_migration_payment.sql. org_id filtering is
 * the only tenant boundary. Every data-access function MUST scope its
 * queries with the orgId this returns — never trust a client-supplied org
 * id for a filter.
 */
export const getCurrentUserResult = cache(
  async (): Promise<CurrentUserResult> => {
    const supabase = await createClient()

    // The proxy has already validated this session against Supabase Auth on
    // this request (getUser). Here the token is only verified locally
    // (signature + expiry), which avoids a second network round trip; for
    // projects still on a symmetric JWT secret getClaims falls back to the
    // server check, so it is never weaker than before.
    const { data: claimsData } = await supabase.auth.getClaims()
    const authUserId = claimsData?.claims?.sub
    if (!authUserId) return { status: "unauthenticated" }
    const authUser = { id: authUserId }

    // The profile row and the desktop permissions only depend on the user id: fetch together.
    const [{ data: row }, { data: desktop }] = await Promise.all([
      supabase
        .from("users")
        .select("id, email, name, user_type, is_active, org_id")
        .eq("uuid", authUser.id)
        .maybeSingle(),
      // desktop.access is newer than the rest; older databases simply lack it.
      selectWithOptionalColumns<{
        full_passenger: boolean | null
        full_vehicle: boolean | null
        full_driver: boolean | null
        full_dispatch: boolean | null
        access?: unknown
      }>(
        (columns) => supabase.from("desktop").select(columns).eq("uuid", authUser.id).limit(1),
        ["full_passenger", "full_vehicle", "full_driver", "full_dispatch"],
        ["access"]
      ).then(({ data }) => ({ data: data?.[0] ?? null })),
    ])

    if (!row) return { status: "denied", reason: "no-profile" }
    if (row.user_type !== "desktop") {
      return { status: "denied", reason: "not-desktop" }
    }
    if (row.is_active === false) {
      return { status: "denied", reason: "inactive" }
    }
    if (await stillOnTemporaryPassword(authUserId, claimsData?.claims?.app_metadata)) {
      return { status: "denied", reason: "must-change-password" }
    }

    // org.status is newer than the rest (migration 20261220000100): older databases have every org active.
    const { data: orgRows } = row.org_id
      ? await selectWithOptionalColumns<{ id: number; org_name: string | null; admin: string | null; status?: string | null }>(
          (columns) => supabase.from("org").select(columns).eq("id", row.org_id as number).limit(1),
          ["id", "org_name", "admin"],
          ["status"]
        )
      : { data: null }
    const org = orgRows?.[0] ?? null
    if (org?.status && org.status !== "active") {
      return { status: "denied", reason: "org-disabled" }
    }

    const isOrgAdmin = !!org && !!org.admin && org.admin === authUser.id

    // Owners must use two-step sign-in. Sessions that already entered a code (aal2) skip the check; otherwise
    // Supabase Auth is asked for the account's factors (the cookie can't be trusted for that).
    const aal = claimsAal(claimsData?.claims)
    if (isOrgAdmin && aal !== "aal2") {
      const { data: fresh } = await supabase.auth.getUser()
      const gate = mfaGate({ hasVerifiedFactor: hasVerifiedTotp(fresh.user?.factors), aal, required: true })
      if (gate === "setup") return { status: "denied", reason: "mfa-setup" }
      if (gate === "challenge") return { status: "denied", reason: "mfa-challenge" }
    }
    const permissions = desktop
      ? {
          fullPassenger: !!desktop.full_passenger,
          fullVehicle: !!desktop.full_vehicle,
          fullDriver: !!desktop.full_driver,
          fullDispatch: !!desktop.full_dispatch,
        }
      : null

    const user: CurrentUser = {
      id: row.id,
      uuid: authUser.id,
      email: row.email,
      name: row.name,
      userType: row.user_type,
      // Guaranteed true here: the `is_active === false` branch above already
      // returned "denied" for a deactivated user.
      isActive: true,
      orgId: row.org_id,
      org: org ? { id: org.id, name: org.org_name } : null,
      isOrgAdmin,
      permissions,
      access: resolveAccess({ isOwner: isOrgAdmin, stored: desktop?.access ?? null, legacy: permissions }),
    }

    return { status: "ok", user }
  }
)

/**
 * True while the account still has the temporary password it was created with. The token's app_metadata
 * says so cheaply; when it does, Supabase Auth is asked too, so a token issued before the password was
 * changed can't keep someone on the "choose a new password" page.
 */
export async function stillOnTemporaryPassword(authUserId: string, claimMetadata: unknown): Promise<boolean> {
  if (!mustChangePassword(claimMetadata)) return false
  const admin = createAdminClient()
  if (!admin) return true
  const { data, error } = await admin.auth.admin.getUserById(authUserId)
  if (error || !data?.user) return true
  return mustChangePassword(data.user.app_metadata)
}

/**
 * For page-level data loaders under app/(app)/* : the layout above them has
 * already handled "unauthenticated" and "denied" with the right screen, so
 * by the time a page's own data-fetching runs, this is expected to resolve.
 * Redirects to /login as a safe fallback if called somewhere that bypassed
 * the layout.
 */
export async function requireCurrentUser(): Promise<CurrentUser> {
  const result = await getCurrentUserResult()
  if (result.status !== "ok") redirect("/login")
  return result.user
}
