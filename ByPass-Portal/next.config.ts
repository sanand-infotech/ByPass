import type { NextConfig } from "next";

// Security headers on every response. Kept to rules that can't break the app's own scripts, maps or the
// mobile API: no inline-script CSP here (that needs per-request nonces and would make every page dynamic).
const SECURITY_HEADERS = [
  // Browsers only use HTTPS for this site (and its subdomains) for two years.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // No other site can show these pages in a frame (clickjacking), plugins are off, and forms and <base>
  // can't be pointed at another origin.
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
]

const nextConfig: NextConfig = {
  // Don't advertise the framework in an X-Powered-By header.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }]
  },
  // "Desktop Users" was renamed "Team & Access"; old bookmarks keep working.
  async redirects() {
    return [{ source: "/desktop-users", destination: "/team", permanent: true }]
  },
  // cacheComponents/PPR is a poor fit here: this is an authenticated
  // operational console where nearly every page is per-org, per-user,
  // live data (trips, driver locations, payments). There is very little
  // to prerender, so the experimental caching model would mostly add
  // Suspense-boundary ceremony for no benefit. Left off deliberately.
  // Import sends the parsed rows to a server action; the default 1 MB is too
  // small for a month of trips. Vercel's own request limit is 4.5 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
