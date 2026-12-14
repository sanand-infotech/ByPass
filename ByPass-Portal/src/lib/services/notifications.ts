import "server-only"

// Ported from routeme/desktopadmin/lib/services/notifications/local_notifications.dart.
// The Flutter app's NotificationService.triggerNotification() POSTs to the
// trips_notifications Edge Function with the anon key as a Bearer token.
// That same call is ported here as a server action helper.

export type SendNotificationResult =
  | { ok: true }
  | { ok: false; error: string }

export type NotificationPayload = {
  userId: number
  title: string
  message: string
  tripId: number
  userType?: string | null
  orgId: number
}

/** Push is off until the server has the Edge Function URL and the anon key it authenticates with. */
export function notificationsConfigured(): boolean {
  return Boolean(process.env.NOTIFICATION_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim())
}

const TIMEOUT_MS = 10_000

let warnedUnconfigured = false

/**
 * Callers treat pushes as best effort and do not log failures, so the reason is logged here, once per cause:
 * a missing NOTIFICATION_URL (for example, not set in Vercel) would otherwise drop every push silently.
 */
function fail(error: string, payload: NotificationPayload): SendNotificationResult {
  console.warn(
    `[push] not sent (user ${payload.userId || `all ${payload.userType ?? "?"}`}, trip ${payload.tripId}): ${error}`
  )
  return { ok: false, error }
}

export async function sendTripNotification(
  payload: NotificationPayload
): Promise<SendNotificationResult> {
  const url = process.env.NOTIFICATION_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    const missing = !url ? "NOTIFICATION_URL" : "NEXT_PUBLIC_SUPABASE_ANON_KEY"
    if (!warnedUnconfigured) {
      warnedUnconfigured = true
      console.error(`[push] ${missing} is not set on the server, so no push notifications are sent.`)
    }
    return { ok: false, error: `${missing} is not configured.` }
  }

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
