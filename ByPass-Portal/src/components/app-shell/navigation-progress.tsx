"use client"

import { useEffect, useRef } from "react"
import { usePathname, useSearchParams } from "next/navigation"

import { beginLinkNavigation, endLinkNavigation, useNavigationPending } from "@/lib/navigation/pending"

/** Programmatic navigations that change the URL can call this so they show the bar too. Prefer useAppRouter. */
export function startNavigationProgress() {
  beginLinkNavigation()
}

/**
 * Thin progress bar at the top of the window. It starts as soon as an internal link is clicked or a
 * router transition begins (filters, date ranges, refresh after a save) and completes when the new
 * page or data has rendered, so a slow load never feels like the click was ignored.
 */
export function NavigationProgress() {
  const bar = useRef<HTMLDivElement>(null)
  const timer = useRef<number | null>(null)
  const pending = useNavigationPending()
  const pathname = usePathname()
  const search = useSearchParams().toString()

  // Link clicks to another URL in this app.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      beginLinkNavigation()
    }
    // <Form> submissions (search boxes) navigate too.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null
      if (e.defaultPrevented || !form || form.method.toLowerCase() !== "get") return
      const action = new URL(form.action || window.location.href, window.location.href)
      if (action.origin === window.location.origin) beginLinkNavigation()
    }
    document.addEventListener("click", onClick)
    document.addEventListener("submit", onSubmit)
    return () => {
      document.removeEventListener("click", onClick)
      document.removeEventListener("submit", onSubmit)
    }
  }, [])

  // The URL changed: the link navigation has rendered.
  useEffect(() => {
    endLinkNavigation()
  }, [pathname, search])

  useEffect(() => {
    const el = bar.current
    if (!el) return
    if (timer.current) window.clearTimeout(timer.current)
    if (pending) {
      el.style.transition = "none"
      el.style.opacity = "1"
      el.style.width = "0%"
      void el.offsetWidth // restart the transition
      el.style.transition = "width 8s cubic-bezier(0.1, 0.6, 0.2, 1), opacity 200ms"
      el.style.width = "85%"
    } else if (el.style.opacity === "1") {
      el.style.transition = "width 150ms ease-out, opacity 300ms ease 150ms"
      el.style.width = "100%"
      el.style.opacity = "0"
      timer.current = window.setTimeout(() => {
        el.style.transition = "none"
        el.style.width = "0%"
      }, 500)
    }
  }, [pending])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5">
      <div ref={bar} className="bg-primary h-full w-0 opacity-0 shadow-[0_0_8px_var(--primary)] motion-reduce:transition-none" />
    </div>
  )
}
