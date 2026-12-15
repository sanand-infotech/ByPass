"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { AlertTriangle, Loader2, RotateCw } from "lucide-react"

import { Button } from "@/components/ui/button"

/** Reference the server logs use for this failure (Server Component errors carry a digest). */
function digestOf(error: unknown): string | null {
  if (error && typeof error === "object" && "digest" in error) {
    const d = (error as { digest?: unknown }).digest
    return typeof d === "string" && d ? d : null
  }
  return null
}

function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false
}

/**
 * The body of an error boundary: what happened in plain words, a Try again button that re-fetches the
 * failed part, and a way back. Never shows the raw error text (it can carry internals); the reference
 * code matches the server log.
 */
export function ErrorPanel({
  error,
  retry,
  title = "This page couldn't load",
  homeHref = "/home",
}: {
  error: unknown
  retry: () => void
  title?: string
  homeHref?: string | null
}) {
  const [retrying, setRetrying] = useState(false)
  const digest = digestOf(error)
  const offline = isOffline()

  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div role="alert" className="flex flex-1 items-center justify-center p-6">
      <div className="bg-card border-border/80 grid w-full max-w-md justify-items-center gap-3 rounded-2xl border p-8 text-center shadow-xs">
        <span className="bg-destructive/10 text-destructive grid size-12 place-items-center rounded-full">
          <AlertTriangle className="size-6" aria-hidden />
        </span>
        <h2 className="text-lg font-semibold">{offline ? "You're offline" : title}</h2>
        <p className="text-muted-foreground text-sm">
          {offline
            ? "Check your internet connection, then try again."
            : "Something went wrong while loading. Your data is safe. Try again, and if it keeps happening, share the reference below with support."}
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            onClick={() => {
              setRetrying(true)
              retry()
              // The boundary re-renders on success; this only re-enables the button if it fails again.
              window.setTimeout(() => setRetrying(false), 1500)
            }}
            disabled={retrying}
          >
            {retrying ? <Loader2 className="size-4 animate-spin" /> : <RotateCw className="size-4" />}
            Try again
          </Button>
          {homeHref ? (
            <Button type="button" variant="outline" asChild>
              <Link href={homeHref}>Go to Home</Link>
            </Button>
          ) : null}
        </div>
        {digest ? <p className="text-muted-foreground mt-1 font-mono text-[11px]">Reference: {digest}</p> : null}
      </div>
    </div>
  )
}
