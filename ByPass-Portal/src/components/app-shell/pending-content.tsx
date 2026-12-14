"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"

import { useNavigationPending } from "@/lib/navigation/pending"
import { cn } from "@/lib/utils"

// Fast loads (prefetched pages, quick refreshes) finish before this, so they never flash.
const SHOW_AFTER_MS = 180

/**
 * Wraps the page content. While a navigation or refresh keeps the old page on screen, the content
 * fades slightly and a "Loading…" pill appears, so the user sees the click was taken. The page stays
 * usable: nothing is blocked, and a newer click simply takes over.
 */
export function PendingContent({ children }: { children: React.ReactNode }) {
  const pending = useNavigationPending()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!pending) {
      const off = window.setTimeout(() => setVisible(false), 0)
      return () => window.clearTimeout(off)
    }
    const on = window.setTimeout(() => setVisible(true), SHOW_AFTER_MS)
    return () => window.clearTimeout(on)
  }, [pending])

  const show = pending && visible
  return (
    <div className="relative flex min-w-0 flex-1 flex-col" aria-busy={show || undefined}>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col transition-opacity duration-200 motion-reduce:transition-none",
          show && "opacity-60 saturate-75"
        )}
      >
        {children}
      </div>
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed top-16 left-1/2 z-40 -translate-x-1/2 transition-all duration-200 motion-reduce:transition-none",
          show ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
        )}
      >
        {show ? (
          <span className="bg-popover text-popover-foreground border-border/80 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-lg">
            <Loader2 className="text-primary size-3.5 animate-spin" aria-hidden />
            Loading…
          </span>
        ) : null}
      </div>
    </div>
  )
}
