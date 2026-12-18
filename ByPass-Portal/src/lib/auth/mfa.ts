/**
 * Two-step sign-in (MFA with an authenticator app, Supabase TOTP). Pure (no imports) so the proxy, the
 * console, the REST API and the tests share one set of rules.
 *
 * - Anyone with a verified authenticator must enter a code on each new sign-in (session "aal2").
 * - Organization owners must set one up; for other office users it is optional.
 */

export type Aal = "aal1" | "aal2"

/** What a signed-in office user has to do before using the console. */
export type MfaGate = "ok" | "challenge" | "setup"

/** Paths a signed-in user can open before finishing two-step sign-in. */
export const MFA_PATHS = ["/mfa"] as const

export function mfaGate(input: { hasVerifiedFactor: boolean; aal: Aal | null | undefined; required: boolean }): MfaGate {
  if (input.hasVerifiedFactor) return input.aal === "aal2" ? "ok" : "challenge"
  return input.required ? "setup" : "ok"
}

/** True when a Supabase user's `factors` include a verified authenticator app (TOTP). */
export function hasVerifiedTotp(factors: unknown): boolean {
  if (!Array.isArray(factors)) return false
  return factors.some((f) => {
    if (!f || typeof f !== "object") return false
    const factor = f as { factor_type?: unknown; status?: unknown }
    return factor.factor_type === "totp" && factor.status === "verified"
  })
}

/** Ids of a Supabase user's verified authenticator apps (TOTP). */
export function verifiedTotpIds(factors: unknown): string[] {
  if (!Array.isArray(factors)) return []
  return factors
    .filter((f) => f && typeof f === "object" && f.factor_type === "totp" && f.status === "verified" && typeof f.id === "string")
    .map((f) => f.id as string)
}

/** The `aal` claim of a Supabase access token. Only call this on a token Supabase Auth has already validated. */
export function tokenAal(token: string | null | undefined): Aal | null {
  if (!token) return null
  const payload = token.split(".")[1]
  if (!payload) return null
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")))
    return json?.aal === "aal2" ? "aal2" : json?.aal === "aal1" ? "aal1" : null
  } catch {
    return null
  }
}

/** Reads `aal` from already-verified JWT claims (getClaims). */
export function claimsAal(claims: unknown): Aal | null {
  const aal = claims && typeof claims === "object" ? (claims as { aal?: unknown }).aal : null
  return aal === "aal2" ? "aal2" : aal === "aal1" ? "aal1" : null
}

/**
 * Supabase's TOTP QR code is an SVG data URL made of many small squares; scaled in the browser they get
 * thin anti-aliased seams that some authenticator apps can't read. This adds shape-rendering="crispEdges"
 * so the squares are drawn solid. Anything unexpected is returned unchanged.
 */
export function crispQrDataUrl(src: string): string {
  const match = /^data:image\/svg\+xml(;[^,]*)?,/.exec(src)
  if (!match) return src
  const body = src.slice(match[0].length)
  let svg: string
  try {
    svg = match[1]?.includes("base64") ? atob(body) : decodeURIComponent(body)
  } catch {
    svg = body
  }
  if (!svg.includes("<svg")) return src
  if (!/shape-rendering=/.test(svg)) svg = svg.replace("<svg", '<svg shape-rendering="crispEdges"')
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** A 6-digit authenticator code with spaces removed, or null when it isn't one. */
export function cleanTotpCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, "")
  return /^\d{6}$/.test(code) ? code : null
}
