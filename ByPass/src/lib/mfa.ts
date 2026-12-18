/**
 * Two-step sign-in (authenticator app, Supabase TOTP). Every platform admin must use it; the portal's
 * platform API refuses sessions without it (mfa_required / mfa_setup_required). Pure, for the tests.
 */

/** A 6-digit authenticator code with spaces removed, or null when it isn't one. */
export function cleanTotpCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, "")
  return /^\d{6}$/.test(code) ? code : null
}

/** Ids of a Supabase user's verified authenticator apps (TOTP). */
export function verifiedTotpIds(factors: unknown): string[] {
  if (!Array.isArray(factors)) return []
  return factors
    .filter((f) => f && typeof f === "object" && f.factor_type === "totp" && f.status === "verified" && typeof f.id === "string")
    .map((f) => f.id as string)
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

/** Where the console sends a signed-in user, from the portal's answer to /me. */
export function mfaRoute(me: { ok: boolean; status?: number; code?: string }): "/" | "/login" | "/mfa" | "/mfa/setup" {
  if (me.ok) return "/"
  if (me.code === "mfa_required") return "/mfa"
  if (me.code === "mfa_setup_required") return "/mfa/setup"
  if (me.status === 401) return "/login"
  return "/"
}
