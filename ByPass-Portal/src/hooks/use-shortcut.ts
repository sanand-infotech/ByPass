"use client"

import { useEffect, useRef } from "react"

import { SHORTCUT_EVENT, type ShortcutAction } from "@/lib/shortcuts"

/**
 * Act on a keyboard shortcut. The handler returns false to leave the shortcut
 * for someone else; otherwise the shortcut counts as handled. The first
 * mounted listener that handles it wins.
 */
export function useShortcut<T extends ShortcutAction["type"]>(
  type: T,
  handler: (action: Extract<ShortcutAction, { type: T }>) => boolean | void,
  enabled = true
) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!enabled) return
    const listener = (e: Event) => {
      const action = (e as CustomEvent<ShortcutAction>).detail
      if (e.defaultPrevented || action?.type !== type) return
      if (ref.current(action as Extract<ShortcutAction, { type: T }>) !== false) e.preventDefault()
    }
    window.addEventListener(SHORTCUT_EVENT, listener)
    return () => window.removeEventListener(SHORTCUT_EVENT, listener)
  }, [type, enabled])
}

/** Fire a shortcut; true when a component handled it. */
export function fireShortcut(action: ShortcutAction): boolean {
  const e = new CustomEvent(SHORTCUT_EVENT, { detail: action, cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}
