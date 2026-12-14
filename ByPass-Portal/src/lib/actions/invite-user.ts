import "server-only"

import { createClient } from "@/lib/supabase/server"

export type InviteUserPayload = {
  userData: Record<string, unknown>
  driversTable?: Record<string, unknown> | null
  passengersTable?: Record<string, unknown> | null
  desktopTable?: Record<string, unknown> | null
}

export type InviteUserResult =
  | { ok: true; email?: string; pass?: string; phone?: string }
  | { ok: false; error: string }

/**
 * Calls the Vercel backend `POST /api/v1/users` when configured. Until the
 * backend URL is set during the cutover, it uses the legacy Supabase Edge Function.
 * The service was ported from
 * OrgController.inviteUser() in
 * routeme/desktopadmin/lib/controller/admin/organization_controller.dart,
 * which is how both Add Driver and Add Passenger actually create accounts:
 * a REAL Supabase Auth user (phone-based, unconfirmed, for passengers;
 * email + a server-generated random password for drivers), then the
 * users/drivers|passengers rows — all server-side with the service role
 * key. The function already exists and is deployed
 * (edge_functions/supabase/functions/create_user/index.ts); this calls it
 * exactly as the Flutter app does, rather than reimplementing its logic
 * (which would need the service role key, never appropriate in app code).
 *
 * A `uuid` inside userData is ignored by the function — it overwrites it
 * with the real auth user id it just created. Harmless to omit; not sent
 * here (the Flutter client sends one, a client-generated v4 that's
 * silently discarded server-side — no reason to replicate that).
 */
export async function inviteUser(payload: InviteUserPayload): Promise<InviteUserResult> {
  const supabase = await createClient()

  const backendURL = process.env.URBANROUTES_BACKEND_URL?.trim()
  if (backendURL) {
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    const { data: { session }, error: sessionError } = await supabase.auth.getSession()
    if (userError || sessionError || !user || !session || session.user.id !== user.id) {
      return { ok: false, error: "Your session has expired. Sign in again and retry." }
    }

    try {
      const baseURL = new URL(backendURL)
      if (baseURL.protocol !== "https:") {
        return { ok: false, error: "The backend URL must use HTTPS." }
      }
      const response = await fetch(new URL("/api/v1/users", baseURL), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userData: payload.userData,
          driversTable: payload.driversTable ?? null,
          passengersTable: payload.passengersTable ?? null,
          desktopTable: payload.desktopTable ?? null,
        }),
      })
      const result: unknown = await response.json()
      if (!response.ok) {
        const message = result && typeof result === "object" &&
            typeof (result as Record<string, unknown>).error === "string"
          ? (result as Record<string, string>).error
          : "Something went wrong, try again later."
        return { ok: false, error: friendlyInviteError(message) }
      }
      if (!result || typeof result !== "object") {
        return { ok: false, error: "The backend returned an invalid response." }
      }
      const values = result as Record<string, unknown>
      return {
        ok: true,
        ...(typeof values.email === "string" ? { email: values.email } : {}),
        ...(typeof values.pass === "string" ? { pass: values.pass } : {}),
        ...(typeof values.phone === "string" ? { phone: values.phone } : {}),
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "The backend request failed.",
      }
    }
  }

  const { data, error } = await supabase.functions.invoke("create_user", {
    body: {
      userData: payload.userData,
      driversTable: payload.driversTable ?? null,
      passengersTable: payload.passengersTable ?? null,
      desktopTable: payload.desktopTable ?? null,
    },
  })

  if (error) {
    let detail = error.message || "Something went wrong, try again later."
    const context = (error as { context?: Response }).context
    if (context && typeof context.text === "function") {
      try {
        const text = await context.text()
        if (text) detail = text
      } catch {
        // keep the generic message
      }
    }

    return { ok: false, error: friendlyInviteError(detail) }
  }

  return { ok: true, ...(data as { email?: string; pass?: string; phone?: string }) }
}

export function friendlyInviteError(message: string): string {
  if (/already/i.test(message) && /phone/i.test(message)) {
    return "Phone number already registered by another user."
  }
  if (/already/i.test(message)) {
    return "Email already exists in system, try changing email."
  }
  return message
}
