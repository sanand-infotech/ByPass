"use client"

import { useEffect, useRef, useTransition } from "react"
import { useRouter } from "next/navigation"

import { beginTransitionNavigation } from "@/lib/navigation/pending"

type Router = ReturnType<typeof useRouter>

/**
 * useRouter with loading feedback. push, replace and refresh run in a transition, so the current page
 * stays usable, `isPending` is true until the new data has rendered, and the app-wide progress bar and
 * content dimming show meanwhile. Use it instead of useRouter wherever a navigation can take a moment.
 */
export function useAppRouter() {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const endRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (isPending && !endRef.current) endRef.current = beginTransitionNavigation()
    if (!isPending && endRef.current) {
      endRef.current()
      endRef.current = null
    }
  }, [isPending])

  // A component that unmounts mid-navigation (e.g. a closed dialog) must not leave the app "loading".
  useEffect(
    () => () => {
      endRef.current?.()
      endRef.current = null
    },
    []
  )

  const push: Router["push"] = (href, options) => startTransition(() => router.push(href, options))
  const replace: Router["replace"] = (href, options) => startTransition(() => router.replace(href, options))
  const refresh: Router["refresh"] = () => startTransition(() => router.refresh())

  return { push, replace, refresh, back: router.back, forward: router.forward, prefetch: router.prefetch, isPending }
}
