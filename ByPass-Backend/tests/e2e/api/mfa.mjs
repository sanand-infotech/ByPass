// Two-step sign-in for the e2e API suites: enrolls an authenticator app (TOTP) for a signed-in user and
// returns a session at aal2. Office owners and platform admins can't use the API without it.
// Local e2e stack only (tests/e2e/supabase/config.jsonc turns TOTP on, as in production).
import { createHmac } from "node:crypto"

function base32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) {
    const v = alphabet.indexOf(ch)
    if (v < 0) throw new Error("bad base32 secret")
    bits += v.toString(2).padStart(5, "0")
  }
  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s), as authenticator apps make it. */
export function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)))
  const hmac = createHmac("sha1", base32(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const n = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(n).padStart(6, "0")
}

async function call(supabase, anon, token, method, path, body) {
  const res = await fetch(`${supabase}/auth/v1${path}`, {
    method,
    headers: { apikey: anon, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`)
  return json
}

/**
 * Enrolls a new authenticator for the user behind `token` (an aal1 session with no verified factor yet,
 * as on a freshly seeded stack) and verifies it. Returns `{ token, secret, factorId }`; `token` is aal2.
 */
export async function enrollTotp(supabase, anon, token) {
  const factor = await call(supabase, anon, token, "POST", "/factors", { factor_type: "totp", friendly_name: `e2e-${Date.now()}` })
  const challenge = await call(supabase, anon, token, "POST", `/factors/${factor.id}/challenge`)
  const session = await call(supabase, anon, token, "POST", `/factors/${factor.id}/verify`, {
    challenge_id: challenge.id,
    code: totp(factor.totp.secret),
  })
  return { token: session.access_token, secret: factor.totp.secret, factorId: factor.id }
}

/** Steps an aal1 session up to aal2 with an already-verified factor. */
export async function challengeTotp(supabase, anon, token, factorId, secret) {
  const challenge = await call(supabase, anon, token, "POST", `/factors/${factorId}/challenge`)
  const session = await call(supabase, anon, token, "POST", `/factors/${factorId}/verify`, { challenge_id: challenge.id, code: totp(secret) })
  return session.access_token
}
