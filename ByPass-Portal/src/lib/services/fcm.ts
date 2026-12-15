import "server-only"

import { createSign } from "node:crypto"

// Sends pushes straight to Firebase Cloud Messaging (HTTP v1) with a Firebase service account, the same way the
// trips_notifications edge function does, so push works from the portal without deploying that function.

export type FirebaseServiceAccount = {
  project_id: string
  client_email: string
  private_key: string
}

/**
 * Env names checked for the service account, first match wins. The value may be the JSON itself or the JSON
 * base64-encoded (the edge function's FCM_SERVICE_ACCOUNT_JSON_BASE64 format), so either can be pasted in.
 */
export const SERVICE_ACCOUNT_ENV_NAMES = [
  "FCM_SERVICE_ACCOUNT_JSON_BASE64",
  "FCM_SERVICE_ACCOUNT_JSON",
  "FIREBASE_SERVICE_ACCOUNT_JSON",
  "FIREBASE_SERVICE_ACCOUNT",
  "GOOGLE_SERVICE_ACCOUNT_JSON",
] as const

type Loaded = { ok: true; account: FirebaseServiceAccount; envName: string } | { ok: false; error: string | null }

/** Parses a service account from raw JSON or base64 JSON. Pure. */
export function parseServiceAccount(raw: string): FirebaseServiceAccount {
  let text = raw.trim()
  // Values pasted with surrounding quotes in a .env file.
  if (text.length > 1 && (text[0] === "'" || text[0] === '"') && text.endsWith(text[0])) {
    text = text.slice(1, -1).trim()
  }
  if (!text.startsWith("{")) {
    text = Buffer.from(text, "base64").toString("utf8").trim()
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error("is not valid JSON or base64 JSON")
  }
  const v = value as Record<string, unknown> | null
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("must be a JSON object")
  if (v.type !== undefined && v.type !== "service_account") {
    throw new Error(`is a "${String(v.type)}" file, not a service account (Firebase → Project settings → Service accounts)`)
  }
  if (typeof v.project_id !== "string" || typeof v.client_email !== "string" || typeof v.private_key !== "string") {
    throw new Error("is missing project_id, client_email or private_key")
  }
  return {
    project_id: v.project_id,
    client_email: v.client_email,
    // A key stored on one line keeps "\n" as two characters.
    private_key: v.private_key.includes("\\n") ? v.private_key.replace(/\\n/g, "\n") : v.private_key,
  }
}

let cached: Loaded | undefined

export function loadServiceAccount(): Loaded {
  if (cached) return cached
  for (const name of SERVICE_ACCOUNT_ENV_NAMES) {
    const raw = process.env[name]?.trim()
    if (!raw) continue
    try {
      cached = { ok: true, account: parseServiceAccount(raw), envName: name }
    } catch (err) {
      const reason = err instanceof Error ? err.message : "is invalid"
      console.error(`[push] ${name} ${reason}; direct Firebase push is off.`)
      cached = { ok: false, error: `${name} ${reason}` }
    }
    return cached
  }
  cached = { ok: false, error: null }
  return cached
}

let accessToken: { value: string; expiresAt: number } | null = null

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url")
}

/** OAuth access token for FCM, from a JWT signed with the service account key. Cached until shortly before expiry. */
async function getAccessToken(account: FirebaseServiceAccount): Promise<string> {
  if (accessToken && accessToken.expiresAt - 60_000 > Date.now()) return accessToken.value
  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  )
  const signer = createSign("RSA-SHA256")
  signer.update(`${header}.${claims}`)
  const signature = signer.sign(account.private_key).toString("base64url")

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
    signal: AbortSignal.timeout(10_000),
  })
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null
  if (!res.ok || !body?.access_token) {
    throw new Error(`Google sign-in for push failed (${res.status}${body?.error ? `: ${body.error}` : ""})`)
  }
  accessToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 }
  return accessToken.value
}

export type FcmMessage = { title: string; body: string; data: Record<string, string> }

export type FcmSendResult =
  | { ok: true }
  /** `staleToken`: the device token is no longer valid and should be removed from the user. */
  | { ok: false; staleToken: boolean; error: string }

/** Sends one message to one device token. Never throws. */
export async function sendFcm(account: FirebaseServiceAccount, token: string, message: FcmMessage): Promise<FcmSendResult> {
  try {
    const bearer = await getAccessToken(account)
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: message.title, body: message.body },
          // The apps read tripId; title/message are repeated for data-only handling.
          data: { ...message.data, title: message.title, message: message.body },
          android: { priority: "HIGH", notification: { channel_id: "trip_updates" } },
          apns: { payload: { aps: { sound: "default" } } },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) return { ok: true }
    if (res.status === 401) accessToken = null
    const err = (await res.json().catch(() => null)) as {
      error?: { status?: string; message?: string; details?: { errorCode?: string }[] }
    } | null
    const code = err?.error?.details?.find((d) => d.errorCode)?.errorCode ?? err?.error?.status ?? ""
    const staleToken = code === "UNREGISTERED" || (code === "INVALID_ARGUMENT" && /registration token/i.test(err?.error?.message ?? ""))
    return { ok: false, staleToken, error: `FCM ${res.status}${code ? ` ${code}` : ""}` }
  } catch (e) {
    return { ok: false, staleToken: false, error: e instanceof Error ? e.message : "FCM request failed" }
  }
}
