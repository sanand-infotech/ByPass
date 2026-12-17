import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

import { MFA_PATHS, hasVerifiedTotp } from "@/lib/auth/mfa"
import { clientIpFrom, ipMatchesAny, parseIpRules, type IpRule } from "@/lib/security/ip"

// Routes reachable without a session. Everything else is gated behind
// login. The `(app)` console (/home, /trips, /schedule, ...) requires a
// session AND a `users` row with user_type = 'desktop' — that second check
// needs a DB read, so it happens once in app/(app)/layout.tsx rather than
// here on every request (mirrors AuthMiddleware in the Flutter app, but
// centralised in one layout instead of one GetMiddleware per route).
const PUBLIC_PATHS = [
  "/login",
  "/reset-password",
  "/sign-up",
  "/careers",
  "/terms",
  "/privacy",
  "/account-deletion",
  // Passenger ride tracking links ("Where's my ride"): the token is the access.
  "/track",
  "/guide",
]

function matchesAny(pathname: string, paths: readonly string[]) {
  return paths.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

function isPublicPath(pathname: string) {
  return matchesAny(pathname, PUBLIC_PATHS)
}

// Public pages that never look at the session. Skipping the Supabase Auth round trip on them (and on the
// token-authenticated mobile API) makes them faster; staff sign-in pages still check it.
const SESSIONLESS_PATHS = ["/careers", "/terms", "/privacy", "/account-deletion", "/track", "/guide", "/api/v1"]

// Staff-only surfaces that CONSOLE_ALLOWED_IPS can restrict to office networks. The mobile apps' API
// (/api/v1), the public site, the guide and passenger tracking links stay reachable from anywhere.
const STAFF_PUBLIC_PATHS = ["/login", "/reset-password", "/sign-up", "/api/maps", "/api/admin"]

function isStaffPath(pathname: string) {
  if (matchesAny(pathname, STAFF_PUBLIC_PATHS)) return true
  if (pathname === "/" || pathname.startsWith("/api/")) return false
  return !isPublicPath(pathname)
}

let cachedRules: { blocked: string; allowed: string; blockedRules: IpRule[]; allowedRules: IpRule[] } | null = null

function ipRules() {
  const blocked = process.env.BLOCKED_IPS ?? ""
  const allowed = process.env.CONSOLE_ALLOWED_IPS ?? ""
  if (!cachedRules || cachedRules.blocked !== blocked || cachedRules.allowed !== allowed) {
    cachedRules = { blocked, allowed, blockedRules: parseIpRules(blocked), allowedRules: parseIpRules(allowed) }
  }
  return cachedRules
}

function forbidden(pathname: string, message: string) {
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: { code: "forbidden", message } }, { status: 403 })
  }
  return new NextResponse(message, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } })
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // IP rules (env vars, no network call). BLOCKED_IPS applies everywhere; CONSOLE_ALLOWED_IPS, when set,
  // limits the staff console and staff sign-in to the listed IPs/CIDRs.
  const { blockedRules, allowedRules } = ipRules()
  if (blockedRules.length > 0 || allowedRules.length > 0) {
    const ip = clientIpFrom((name) => request.headers.get(name))
    if (ipMatchesAny(ip, blockedRules)) {
      return forbidden(pathname, "Access from your network has been blocked.")
    }
    // Without a client IP the allow-list can't be applied, so it is skipped. (On Vercel there always is one;
    // `next start` locally reports the loopback address.)
    if (ip && allowedRules.length > 0 && isStaffPath(pathname) && !ipMatchesAny(ip, allowedRules)) {
      return forbidden(pathname, "The ByPass console is only available from your organization's approved networks.")
    }
  }

  if (pathname === "/" || matchesAny(pathname, SESSIONLESS_PATHS)) {
    return NextResponse.next({ request })
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value)
          }
          response = NextResponse.next({ request })
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options)
          }
        },
      },
    }
  )

  // getUser() re-validates the token against Supabase Auth rather than just
  // decoding the local cookie, so an already-revoked session is caught here.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Password recovery lands on /reset-password with a Supabase-issued
  // temporary session attached. Do not bounce it away from that page even
  // though a session exists — same caveat the Flutter app's
  // AlreadySignedInMiddleware comment calls out on its reset-password route.
  if (user && pathname === "/login") {
    return NextResponse.redirect(new URL("/home", request.url))
  }

  if (
    !user &&
    !isPublicPath(pathname) &&
    pathname !== "/" &&
    !pathname.startsWith("/api/")
  ) {
    const redirectUrl = new URL("/login", request.url)
    redirectUrl.searchParams.set("next", pathname)
    return NextResponse.redirect(redirectUrl)
  }

  // Two-step sign-in: an account with a verified authenticator app must enter a code on each new sign-in
  // before any page, server action or API here. The factor list comes from Supabase Auth (getUser above),
  // not from the cookie, so it can't be hidden by editing the cookie. Owners who still have to set one
  // up are sent to /mfa/setup by the console layout (that needs the org, a database read).
  if (user && !isPublicPath(pathname) && !matchesAny(pathname, MFA_PATHS) && hasVerifiedTotp(user.factors)) {
    const { data: assurance } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (assurance?.currentLevel !== "aal2") {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { ok: false, error: { code: "mfa_required", message: "Enter the code from your authenticator app first." } },
          { status: 401 }
        )
      }
      const mfaUrl = new URL("/mfa", request.url)
      if (pathname !== "/") mfaUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`)
      return NextResponse.redirect(mfaUrl)
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static, _next/image (Next.js internals)
     * - favicon.ico, sitemap.xml, robots.txt
     * - common static file extensions
     */
    "/((?!_next/static|_next/image|maplibre|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|js|mjs)$).*)",
  ],
}
