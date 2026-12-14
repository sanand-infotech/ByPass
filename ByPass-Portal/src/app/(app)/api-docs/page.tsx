import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

import { ApiDocsView } from "@/components/api-docs/api-docs-view"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { hasOlaMapsCredentials } from "@/lib/ola-maps/client"

export const metadata: Metadata = { title: "API Reference" }

// Hidden from the portal for now: the page answers 404 and its sidebar link is commented out in
// src/components/app-shell/nav-data.ts. Set to false (and restore the link) to bring it back.
const PAGE_HIDDEN = true

export default async function ApiDocsPage() {
  if (PAGE_HIDDEN) notFound()
  await requireCurrentUser()

  const hdrs = await headers()
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? ""
  const proto = hdrs.get("x-forwarded-proto") ?? (host.includes("localhost") ? "http" : "https")
  const origin = host ? `${proto}://${host}` : ""

  // Only pass booleans — never expose API keys, secrets, or tokens to the client UI.
  const restKeysConfigured = Boolean(
    process.env.PORTAL_REST_API_KEYS?.trim() ||
      process.env.REST_API_KEY?.trim() ||
      process.env.API_SECRET_KEY?.trim()
  )
  const olaMapsConfigured = hasOlaMapsCredentials()

  return (
    <ApiDocsView
      origin={origin}
      restKeysConfigured={restKeysConfigured}
      olaMapsConfigured={olaMapsConfigured}
    />
  )
}
