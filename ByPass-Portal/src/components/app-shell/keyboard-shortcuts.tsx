"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import { toast } from "sonner"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { fireShortcut } from "@/hooks/use-shortcut"
import { resolveShortcut, SHORTCUT_HELP } from "@/lib/shortcuts"

function overlayOpen() {
  return !!document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]'
  )
}

/**
 * App-wide keyboard shortcuts. Keys become `portal:shortcut` events that the
 * page's own controls act on (date filter, new-trip dialog, Schedule groups);
 * what no control handles falls back here (search, navigation, help).
 */
export function KeyboardShortcuts({ canCreateTrips }: { canCreateTrips: boolean }) {
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [helpOpen, setHelpOpen] = useState(false)
  const pendingGo = useRef<number | null>(null)

  // /trips?new=1 (from "N" on a page without a New trip button): open the dialog once it has mounted.
  const wantsNewTrip = pathname === "/trips" && searchParams.get("new") === "1"
  useEffect(() => {
    if (!wantsNewTrip) return
    // The URL changes before the Trips page has mounted its dialog: retry until it answers (up to ~6s).
    let tries = 0
    const id = window.setInterval(() => {
      tries++
      if (!fireShortcut({ type: "new-trip" }) && tries < 30) return
      window.clearInterval(id)
      const params = new URLSearchParams(window.location.search)
      params.delete("new")
      const qs = params.toString()
      router.replace(qs ? `/trips?${qs}` : "/trips", { scroll: false })
    }, 200)
    return () => window.clearInterval(id)
  }, [wantsNewTrip, router])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return
      const target = e.target as HTMLElement | null
      const { action, pendingGo: next } = resolveShortcut(
        {
          key: e.key,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          targetTag: target?.tagName ?? null,
          targetEditable: !!target?.isContentEditable,
          overlayOpen: overlayOpen(),
        },
        pendingGo.current != null && Date.now() - pendingGo.current < 1500
      )
      pendingGo.current = next ? Date.now() : null
      if (!action) return
      e.preventDefault()

      if (fireShortcut(action)) return
      switch (action.type) {
        case "go":
          router.push(action.href)
          break
        case "help":
          setHelpOpen(true)
          break
        case "refresh":
          router.refresh()
          toast("Refreshing…", { duration: 1200 })
          break
        case "search": {
          const input = document.querySelector<HTMLInputElement>('[data-shortcut="search"], main input[name="q"], main input[type="search"]')
          if (input) {
            input.focus()
            input.select()
          } else {
            // No search box on this page: open the ⌘K quick search (it listens on window).
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))
          }
          break
        }
        case "new-trip":
          if (canCreateTrips) router.push("/trips?new=1")
          break
        default:
          break
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [router, canCreateTrips])

  return (
    <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>They work anywhere except while you type in a field or a dialog is open.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
          {SHORTCUT_HELP.map((s) => (
            <div key={s.label} className="contents">
              <dt className="flex gap-1">
                {s.keys.map((k, i) =>
                  k === "–" ? (
                    <span key={i} className="text-muted-foreground">–</span>
                  ) : (
                    <kbd key={i} className="bg-muted border-border min-w-6 rounded-md border px-1.5 py-0.5 text-center font-mono text-xs">
                      {k}
                    </kbd>
                  )
                )}
              </dt>
              <dd className="text-muted-foreground">{s.label}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
