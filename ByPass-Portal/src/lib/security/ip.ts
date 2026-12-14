// IP helpers for the request proxy: read the client IP and match it against allow/deny lists.
// Pure and import-free so node:test can load it and it runs in the proxy without extra cost.

type ParsedIp = { version: 4 | 6; value: bigint }

function parseIpv4(ip: string): bigint | null {
  const parts = ip.split(".")
  if (parts.length !== 4) return null
  let value = BigInt(0)
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    value = (value << BigInt(8)) | BigInt(n)
  }
  return value
}

function parseIpv6(ip: string): bigint | null {
  let text = ip.toLowerCase()
  const zone = text.indexOf("%")
  if (zone !== -1) text = text.slice(0, zone)

  // An embedded IPv4 tail, e.g. ::ffff:192.0.2.1, becomes two hex groups.
  if (text.includes(".")) {
    const lastColon = text.lastIndexOf(":")
    if (lastColon === -1) return null
    const v4 = parseIpv4(text.slice(lastColon + 1))
    if (v4 === null) return null
    const hi = ((v4 >> BigInt(16)) & BigInt(0xffff)).toString(16)
    const lo = (v4 & BigInt(0xffff)).toString(16)
    text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = text.split("::")
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(":") : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : []
  const groupsGiven = head.length + rest.length
  if (halves.length === 1 && groupsGiven !== 8) return null
  if (halves.length === 2 && groupsGiven > 7) return null
  const groups = [...head, ...Array(8 - groupsGiven).fill("0"), ...rest]

  let value = BigInt(0)
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null
    value = (value << BigInt(16)) | BigInt(parseInt(group, 16))
  }
  return value
}

export function parseIp(raw: string): ParsedIp | null {
  const ip = raw.trim().replace(/^\[|\]$/g, "")
  if (!ip) return null
  const v4 = parseIpv4(ip)
  if (v4 !== null) return { version: 4, value: v4 }
  if (!ip.includes(":")) return null
  const v6 = parseIpv6(ip)
  if (v6 === null) return null
  // Treat IPv4-mapped IPv6 (::ffff:a.b.c.d) as the IPv4 address it carries.
  if (v6 >> BigInt(32) === BigInt(0xffff)) return { version: 4, value: v6 & BigInt(0xffffffff) }
  return { version: 6, value: v6 }
}

export type IpRule = { version: 4 | 6; network: bigint; prefix: number }

/** Parses one entry such as `203.0.113.7`, `203.0.113.0/24` or `2001:db8::/32`. Returns null when invalid. */
export function parseIpRule(entry: string): IpRule | null {
  const [addr, prefixText, extra] = entry.trim().split("/")
  if (extra !== undefined) return null
  const ip = parseIp(addr ?? "")
  if (!ip) return null
  const bits = ip.version === 4 ? 32 : 128
  let prefix = bits
  if (prefixText !== undefined) {
    if (!/^\d{1,3}$/.test(prefixText)) return null
    prefix = Number(prefixText)
    if (prefix > bits) return null
  }
  const shift = BigInt(bits - prefix)
  const network = (ip.value >> shift) << shift
  return { version: ip.version, network, prefix }
}

/** Parses a comma, space or newline separated list (an env var). Invalid entries are skipped. */
export function parseIpRules(list: string | undefined | null): IpRule[] {
  if (!list) return []
  return list
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(parseIpRule)
    .filter((rule): rule is IpRule => rule !== null)
}

export function ipMatchesAny(ip: string | null, rules: IpRule[]): boolean {
  if (!ip || rules.length === 0) return false
  const parsed = parseIp(ip)
  if (!parsed) return false
  return rules.some((rule) => {
    if (rule.version !== parsed.version) return false
    const bits = rule.version === 4 ? 32 : 128
    const shift = BigInt(bits - rule.prefix)
    return (parsed.value >> shift) << shift === rule.network
  })
}

/**
 * The visitor's IP. On Vercel, `x-vercel-forwarded-for` / `x-forwarded-for` are set by the platform (it does
 * not pass through a client-supplied X-Forwarded-For), so the first entry is the real client. Locally there
 * is no such header and this returns null.
 */
export function clientIpFrom(getHeader: (name: string) => string | null | undefined): string | null {
  for (const name of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const value = getHeader(name)
    const first = value?.split(",")[0]?.trim()
    if (first && parseIp(first)) return first
  }
  return null
}

/**
 * Where to send someone after login. Only same-site paths are allowed: `//evil.example`, `/\evil.example`
 * and absolute URLs would leave the site (an open redirect), so they fall back to the default.
 */
export function safeRedirectPath(next: string | null | undefined, fallback = "/home"): string {
  if (!next || typeof next !== "string") return fallback
  if (!next.startsWith("/")) return fallback
  if (next.startsWith("//") || next.startsWith("/\\")) return fallback
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback
  return next
}
