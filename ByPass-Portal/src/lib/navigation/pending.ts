"use client"

import { useSyncExternalStore } from "react"

/**
 * App-wide "something is loading" signal for navigations that keep the current page on screen:
 * link clicks to another URL and router.push / replace / refresh (filters, date ranges, saves).
 * The top progress bar and the content dimming read it. Next.js shows loading.tsx only when a new
 * route segment loads, so without this a filter change looks like the click was ignored.
 */

let linkPending = false
let transitions = 0
let linkTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

// Never leave the page dimmed if a navigation is abandoned or fails silently.
const LINK_TIMEOUT_MS = 15_000

function emit() {
  for (const l of listeners) l()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const snapshot = () => linkPending || transitions > 0
const serverSnapshot = () => false

/** A link to another URL was clicked; cleared when the URL changes. */
export function beginLinkNavigation() {
  if (linkTimer) clearTimeout(linkTimer)
  linkTimer = setTimeout(endLinkNavigation, LINK_TIMEOUT_MS)
  if (!linkPending) {
    linkPending = true
    emit()
  }
}

export function endLinkNavigation() {
  if (linkTimer) clearTimeout(linkTimer)
  linkTimer = null
  if (linkPending) {
    linkPending = false
    emit()
  }
}

/** A router transition started (useAppRouter). Call the returned function once it settles. */
export function beginTransitionNavigation(): () => void {
  transitions += 1
  emit()
  let done = false
  return () => {
    if (done) return
    done = true
    transitions = Math.max(0, transitions - 1)
    emit()
  }
}

/** True while any in-app navigation or refresh is loading. */
export function useNavigationPending() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot)
}
