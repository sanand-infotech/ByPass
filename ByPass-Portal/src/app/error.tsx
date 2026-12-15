"use client"

import { ErrorPanel } from "@/components/shared/error-panel"

/** Errors on pages outside the console (sign-in, public site, tracking links, print views). */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-svh flex-col">
      <ErrorPanel error={error} retry={retry} title="Something went wrong" homeHref="/" />
    </main>
  )
}
