import "server-only"

import { isMissingTableError } from "@/lib/api/db-errors"
import { loadServiceAccount, sendFcm, type FirebaseServiceAccount } from "@/lib/services/fcm"
import { createAdminClient } from "@/lib/supabase/admin"
import type { UserType } from "@/lib/supabase/database.types"
import { pushDecision, type OrgPushSettings, type PushCategory } from "@/lib/notifications/push-categories"
import { loadMutedCategories, loadOrgPushSettings } from "@/lib/notifications/push-settings"

// Two ways to deliver a push, chosen by what the server has:
//   1. "fcm": a Firebase service account in the portal env (see SERVICE_ACCOUNT_ENV_NAMES) plus
//      SUPABASE_SERVICE_ROLE_KEY. The portal reads users.fcmToken, saves the inbox row and calls FCM itself.
//   2. "edge_function": NOTIFICATION_URL, the trips_notifications Edge Function the Flutter console used
//      (POSTed with the anon key as a Bearer token). It does the same work inside Supabase.
// Either way pushes are best effort: callers never fail an action because a push did not go out.

export type SendNotificationResult =
  /** `skipped`: the organization turned this category off, so nothing was sent. */
  | { ok: true; pushed?: number; skipped?: "category_disabled" | "muted" }
  | { ok: false; error: string }

export type NotificationPayload = {
  userId: number
  title: string
  message: string
  tripId: number
  userType?: string | null
  orgId: number
  /** Which kind of notification this is. Decides whether it is sent (org settings) and pushed (user mutes). */
  category: PushCategory
  /** Extra keys for the app (for example ticketId), sent as FCM data next to `type` and `tripId`. */
  data?: Record<string, string>
}

export type NotificationsMode = "fcm" | "edge_function" | "off"

export function notificationsMode(): NotificationsMode {
  if (loadServiceAccount().ok && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return "fcm"
  if (process.env.NOTIFICATION_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) return "edge_function"
  return "off"
}

/** Push is off until the server has either a Firebase service account or the Edge Function URL. */
export function notificationsConfigured(): boolean {
  return notificationsMode() !== "off"
}

/** Why push is off or degraded, for the health check. Never includes secret values. */
export function notificationsSetupIssue(): string | null {
  const sa = loadServiceAccount()
  if (!sa.ok && sa.error) return sa.error
  if (sa.ok && !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return "SUPABASE_SERVICE_ROLE_KEY is needed to send pushes with the Firebase service account."
  }
  if (notificationsMode() === "off") return "Set FCM_SERVICE_ACCOUNT_JSON_BASE64 (or NOTIFICATION_URL) to turn push on."
  return null
}

const TIMEOUT_MS = 10_000
/** Parallel FCM sends for a role broadcast. */
const BROADCAST_CONCURRENCY = 10

let warnedUnconfigured = false

/**
 * Callers treat pushes as best effort and do not log failures, so the reason is logged here, once per cause:
 * a missing setting (for example, not set in Vercel) would otherwise drop every push silently.
 */
function fail(error: string, payload: NotificationPayload): SendNotificationResult {
  console.warn(
    `[push] not sent (user ${payload.userId || `all ${payload.userType ?? "?"}`}, trip ${payload.tripId}): ${error}`
  )
  return { ok: false, error }
}

export async function sendTripNotification(payload: NotificationPayload): Promise<SendNotificationResult> {
  const org = await loadOrgPushSettings(payload.orgId)
  if (pushDecision(payload.category, org, []) === "skip") return { ok: true, pushed: 0, skipped: "category_disabled" }

  const mode = notificationsMode()
  if (mode === "fcm") {
    const sa = loadServiceAccount()
    if (sa.ok) return sendDirect(sa.account, payload, org)
  }
  if (mode === "edge_function") return sendViaEdgeFunction(payload, org)

  const issue = notificationsSetupIssue() ?? "Push is not configured."
  if (!warnedUnconfigured) {
    warnedUnconfigured = true
    console.error(`[push] ${issue} No push notifications are sent.`)
  }
  return { ok: false, error: issue }
}

type Recipient = { id: number; org_id: number | null; fcmToken: string | null }

async function sendDirect(account: FirebaseServiceAccount, payload: NotificationPayload, org: OrgPushSettings): Promise<SendNotificationResult> {
  const admin = createAdminClient()
  if (!admin) return fail("SUPABASE_SERVICE_ROLE_KEY is not configured.", payload)

  // Recipients are always limited to the sender's organization.
  let query = admin.from("users").select("id, org_id, fcmToken").eq("org_id", payload.orgId)
  if (payload.userId > 0) {
    query = query.eq("id", payload.userId)
  } else {
    if (!payload.userType) return fail("userType is required for a broadcast.", payload)
    // Deactivated accounts get nothing; is_active null (older rows) counts as active.
    query = query.eq("user_type", payload.userType as UserType).or("is_active.is.null,is_active.eq.true")
  }
  const { data, error } = await query
  if (error) return fail(`Could not read recipients (${error.code ?? "db"})`, payload)
  const recipients = (data ?? []) as Recipient[]
  if (recipients.length === 0) {
    return payload.userId > 0 ? fail("Recipient not found in this organization.", payload) : { ok: true, pushed: 0 }
  }

  // Users who muted this category still get the inbox copy, just no push. Locked categories ignore mutes.
  const muted = await loadMutedCategories(recipients.map((r) => r.id))
  const pushable = new Set(
    recipients.filter((r) => pushDecision(payload.category, org, muted.get(r.id) ?? []) === "push").map((r) => r.id)
  )

  // In-app inbox copy first, so a missed push (or a phone without a token) can still be read.
  const rows = recipients.map((r) => ({
    org_id: payload.orgId,
    user_id: r.id,
    trip_id: payload.tripId > 0 ? payload.tripId : null,
    title: payload.title.slice(0, 200),
    message: payload.message.slice(0, 2000),
  }))
  const { error: inboxError } = await admin.from("notifications").insert(rows as never)
  if (inboxError && !isMissingTableError(inboxError)) {
    console.warn(`[push] inbox rows not saved for trip ${payload.tripId} (${inboxError.code ?? "db"})`)
  }

  const targets = recipients.filter((r) => pushable.has(r.id) && typeof r.fcmToken === "string" && r.fcmToken.trim() !== "")
  if (targets.length === 0) {
    // Nothing to push to (muted, or no token); the inbox row still reaches the user.
    return { ok: true, pushed: 0, ...(payload.userId > 0 && pushable.size === 0 ? { skipped: "muted" as const } : {}) }
  }

  const message = {
    title: payload.title,
    body: payload.message,
    data: { ...payload.data, type: payload.category, tripId: String(payload.tripId) },
  }
  let pushed = 0
  let lastError: string | null = null
  for (let i = 0; i < targets.length; i += BROADCAST_CONCURRENCY) {
    const batch = targets.slice(i, i + BROADCAST_CONCURRENCY)
    const results = await Promise.all(batch.map((r) => sendFcm(account, r.fcmToken!.trim(), message)))
    const stale: Recipient[] = []
    for (let j = 0; j < results.length; j++) {
      const result = results[j]
      if (result.ok) {
        pushed++
        continue
      }
      lastError = result.error
      if (result.staleToken) stale.push(batch[j])
    }
    // The app was uninstalled or the token rotated: stop pushing to it. Only clears that exact token.
    for (const r of stale) {
      await admin.from("users").update({ fcmToken: "" } as never).eq("id", r.id).eq("fcmToken", r.fcmToken!)
    }
  }

  if (payload.userId > 0 && pushed === 0) return fail(lastError ?? "Push was not delivered.", payload)
  if (lastError) console.warn(`[push] ${targets.length - pushed} of ${targets.length} pushes failed for trip ${payload.tripId}: ${lastError}`)
  return { ok: true, pushed }
}

async function sendViaEdgeFunction(payload: NotificationPayload, org: OrgPushSettings): Promise<SendNotificationResult> {
  // The edge function pushes without reading mutes, so a muted single recipient is skipped here.
  // (Role broadcasts can't be filtered on this path; use the Firebase service account for that.)
  if (payload.userId > 0) {
    const muted = await loadMutedCategories([payload.userId])
    if (pushDecision(payload.category, org, muted.get(payload.userId) ?? []) !== "push") {
      return { ok: true, pushed: 0, skipped: "muted" }
    }
  }
  const url = process.env.NOTIFICATION_URL!.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim()
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({
        userId: payload.userId,
        title: payload.title,
        message: payload.message,
        tripId: payload.tripId,
        userType: payload.userType ?? null,
        orgId: payload.orgId,
        type: payload.category,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) {
      // Short reason only: the function's error body never carries tokens or keys.
      const detail = (await res.text().catch(() => "")).slice(0, 200)
      return fail(`Notification service error (${res.status})${detail ? `: ${detail}` : ""}`, payload)
    }
    return { ok: true }
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")
    return fail(
      timedOut ? `Notification service did not answer within ${TIMEOUT_MS / 1000}s` : err instanceof Error ? err.message : "Unknown notification error",
      payload
    )
  }
}
