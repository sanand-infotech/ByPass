import { createHash, timingSafeEqual } from "node:crypto"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { NextRequest } from "next/server"

import { apiError } from "@/lib/api/response"
import { hasVerifiedTotp, mfaGate, tokenAal } from "@/lib/auth/mfa"
import { mustChangePassword } from "@/lib/auth/password-policy"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { Database, UserType } from "@/lib/supabase/database.types"

export type RestAuthContext = {
  supabase: SupabaseClient<Database>
  authUserId: string
  userId: number
  userUuid: string
  orgId: number
  userType: UserType
  driverId: number | null
  /** `passengers.id` for a passenger account, otherwise null. */
  passengerId: number | null
  name: string | null
  email: string | null
  fullDispatch: boolean
  fullDriver: boolean
  fullVehicle: boolean
  fullPassenger: boolean
  canDispatch: boolean
  canManageDrivers: boolean
  canManagePassengers: boolean
  /** Set on new driver accounts until they replace their temporary password. */
  mustChangePassword: boolean
}

function configuredApiKeys(): string[] {
  const raw =
    process.env.PORTAL_REST_API_KEYS ||
    process.env.REST_API_KEY ||
    process.env.API_SECRET_KEY ||
    ""
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)
}

function safeEquals(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a).digest()
  const digestB = createHash("sha256").update(b).digest()
  return timingSafeEqual(digestA, digestB)
}

function extractApiKey(req: NextRequest): string | null {
  const headerKey = req.headers.get("x-api-key")?.trim()
  if (headerKey) return headerKey

  const auth = req.headers.get("authorization")?.trim()
  if (auth && auth.toLowerCase().startsWith("apikey ")) {
    const token = auth.slice(7).trim()
    return token || null
  }
  return null
}

export function extractSupabaseToken(req: NextRequest): string | null {
  const dedicated =
    req.headers.get("x-supabase-token")?.trim() ||
    req.headers.get("x-supabase-access-token")?.trim()
  if (dedicated) return dedicated

  const auth = req.headers.get("authorization")?.trim()
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim()
    return token || null
  }
  return null
}

export function verifyRestApiKey(req: NextRequest): Response | null {
  const keys = configuredApiKeys()
  if (keys.length === 0) {
    return apiError(
      "REST API keys are not configured on the server (set PORTAL_REST_API_KEYS).",
      503,
      "api_keys_unconfigured"
    )
  }

  const presented = extractApiKey(req)
  if (!presented || !keys.some((k) => safeEquals(k, presented))) {
    return apiError("Missing or invalid API key.", 401, "invalid_api_key")
  }
  return null
}

/**
 * Passenger accounts are denied on every route unless it opts in with
 * `allowPassenger`. Legacy routes were written for staff and drivers, so this keeps
 * them closed by default; passenger endpoints live under /api/v1/passenger/*.
 */
export type AuthenticateOptions = {
  allowPassenger?: boolean
  /**
   * Driver accounts with no drivers row are rejected (403 driver_missing): several routes check
   * ownership against ctx.driverId, which would be null. Only /me opts in, so the app can show
   * its "no driver profile" screen.
   */
  allowMissingDriver?: boolean
}

export async function authenticateRestRequest(
  req: NextRequest,
  opts: AuthenticateOptions = {}
): Promise<{ ctx: RestAuthContext } | { response: Response }> {
  const keyError = verifyRestApiKey(req)
  if (keyError) return { response: keyError }

  const token = extractSupabaseToken(req)
  if (!token) {
    return {
      response: apiError(
        "Missing Supabase session token (pass Authorization: Bearer <token> or x-supabase-token).",
        401,
        "missing_supabase_token"
      ),
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    return {
      response: apiError("Supabase client environment is not configured.", 500),
    }
  }

  const supabase = createClient<Database>(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const {
    data: { user: authUser },
    error: authError,
  } = await supabase.auth.getUser(token)

  if (authError || !authUser) {
    return {
      response: apiError(
        authError?.message || "Invalid or expired Supabase session token.",
        401,
        "invalid_supabase_token"
      ),
    }
  }

  const { data: userRow, error: userErr } = await supabase
    .from("users")
    .select("id, uuid, org_id, user_type, name, email, is_active")
    .eq("uuid", authUser.id)
    .maybeSingle()

  if (userErr || !userRow || userRow.is_active === false) {
    return {
      response: apiError("User account not found or inactive.", 403, "user_inactive"),
    }
  }

  if (!userRow.org_id) {
    return {
      response: apiError(
        "User account is not linked to an organization.",
        403,
        "no_organization"
      ),
    }
  }

  // Disabled or deleted from the ByPass root console. Older databases have no org.status: every org is active.
  const { data: orgRows } = await selectWithOptionalColumns<{ id: number; status?: string | null }>(
    (columns) => supabase.from("org").select(columns).eq("id", userRow.org_id as number).limit(1),
    ["id"],
    ["status"]
  )
  const orgStatus = orgRows?.[0]?.status
  if (orgStatus && orgStatus !== "active") {
    return {
      response: apiError("Your organisation's access to ByPass is paused. Contact the ByPass team.", 403, "org_disabled"),
    }
  }

  if (userRow.user_type === "passenger" && !opts.allowPassenger) {
    return {
      response: apiError(
        "Passenger accounts cannot use this endpoint. Use /api/v1/passenger/*.",
        403,
        "forbidden"
      ),
    }
  }
  let fullDispatch = false
  let fullDriver = false
  let fullVehicle = false
  let fullPassenger = false

  if (userRow.user_type === "desktop") {
    // Two-step sign-in applies to office users on the API too: a token from a sign-in without the code is
    // refused when the account has an authenticator app, and an owner must set one up first.
    const aal = tokenAal(token)
    if (aal !== "aal2") {
      const hasFactor = hasVerifiedTotp(authUser.factors)
      let required = false
      if (!hasFactor) {
        const { data: orgRow } = await supabase.from("org").select("admin").eq("id", userRow.org_id).maybeSingle()
        required = !!orgRow?.admin && orgRow.admin === authUser.id
      }
      const gate = mfaGate({ hasVerifiedFactor: hasFactor, aal, required })
      if (gate === "challenge") {
        return { response: apiError("Enter the code from your authenticator app first.", 401, "mfa_required") }
      }
      if (gate === "setup") {
        return { response: apiError("Set up two-step sign-in in the portal first.", 403, "mfa_setup_required") }
      }
    }

    const { data: desktopRow } = await supabase
      .from("desktop")
      .select("full_dispatch, full_driver, full_vehicle, full_passenger")
      .eq("uuid", userRow.uuid ?? authUser.id)
      .maybeSingle()

    if (!desktopRow) {
      return {
        response: apiError("Desktop operator profile missing.", 403, "desktop_missing"),
      }
    }
    fullDispatch = Boolean(desktopRow.full_dispatch)
    fullDriver = Boolean(desktopRow.full_driver)
    fullVehicle = Boolean(desktopRow.full_vehicle)
    fullPassenger = Boolean(desktopRow.full_passenger)
  }

  let driverId: number | null = null
  if (userRow.user_type === "driver") {
    const { data: driverRow } = await supabase
      .from("drivers")
      .select("id")
      .eq("uuid", userRow.uuid ?? authUser.id)
      .eq("org_id", userRow.org_id)
      .maybeSingle()
    driverId = driverRow?.id ?? null
    if (driverId === null && !opts.allowMissingDriver) {
      return {
        response: apiError("No driver profile is linked to this account. Contact your office.", 403, "driver_missing"),
      }
    }
  }

  let passengerId: number | null = null
  if (userRow.user_type === "passenger") {
    const { data: passengerRow } = await supabase
      .from("passengers")
      .select("id")
      .eq("uuid", userRow.uuid ?? authUser.id)
      .eq("org_id", userRow.org_id)
      .maybeSingle()
    passengerId = passengerRow?.id ?? null
  }
  const userType = (userRow.user_type ?? "desktop") as UserType
  const isAdmin =
    userType !== "desktop" && userType !== "driver" && userType !== "passenger"

  return {
    ctx: {
      supabase,
      authUserId: authUser.id,
      userId: userRow.id,
      userUuid: userRow.uuid ?? authUser.id,
      orgId: userRow.org_id,
      userType,
      driverId,
      passengerId,
      name: userRow.name,
      email: userRow.email,
      fullDispatch,
      fullDriver,
      fullVehicle,
      fullPassenger,
      canDispatch: isAdmin || (userType === "desktop" && fullDispatch),
      canManageDrivers: isAdmin || (userType === "desktop" && fullDriver),
      canManagePassengers: isAdmin || (userType === "desktop" && fullPassenger),
      mustChangePassword: mustChangePassword(authUser.app_metadata),
    },
  }
}

/** True for admin and desktop operators; false for drivers and passengers. */
export function isStaff(ctx: Pick<RestAuthContext, "userType">): boolean {
  return ctx.userType !== "driver" && ctx.userType !== "passenger"
}

/** 403 response for drivers and passengers on org-wide (staff-only) reads, otherwise null. */
export function denyNonStaff(ctx: Pick<RestAuthContext, "userType">): Response | null {
  return isStaff(ctx)
    ? null
    : apiError("Forbidden: staff access required.", 403, "forbidden")
}

/**
 * Routes that list driver records (documents, runs, tickets, settlements, change requests) serve drivers
 * their own rows; staff need driver-management or dispatch access. 403 for other staff, otherwise null.
 */
export function denyStaffWithoutDriverAccess(ctx: Pick<RestAuthContext, "userType" | "canDispatch" | "canManageDrivers">): Response | null {
  if (ctx.userType === "driver") return null
  return ctx.canDispatch || ctx.canManageDrivers
    ? null
    : apiError("Forbidden: driver or dispatch access required.", 403, "forbidden")
}

/** 400 for an id query parameter that is present but not a positive integer, otherwise null. */
export function invalidIdParam(value: string | null, name = "driverId"): Response | null {
  if (value === null || value.trim() === "") return null
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? null : apiError(`${name} must be a positive whole number.`, 400, "invalid_request")
}
