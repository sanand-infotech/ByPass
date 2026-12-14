import type { Metadata } from "next"

import { ConsoleLogo } from "@/components/brand"
import { LoginForm } from "./login-form"

export const metadata: Metadata = { title: "Sign in" }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams
  // Only same-site paths, never an absolute URL from the query string.
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/"
  return (
    <main className="grid min-h-dvh place-items-center bg-navy p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <ConsoleLogo onDark />
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-xl">
          <h1 className="text-lg font-bold">Sign in</h1>
          <p className="mt-1 text-sm text-muted">For Sanand&apos;s ByPass platform team only.</p>
          <LoginForm next={safeNext} initialError={error === "not-admin" ? "That account is not a ByPass platform admin." : null} />
        </div>
      </div>
    </main>
  )
}
