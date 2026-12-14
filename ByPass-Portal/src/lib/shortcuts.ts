// Keyboard shortcuts for dispatchers. Pure (no imports) so the unit tests load it.

export type ShortcutAction =
  | { type: "new-trip" }
  | { type: "search" }
  | { type: "date" }
  | { type: "prev-period" }
  | { type: "next-period" }
  | { type: "today" }
  | { type: "refresh" }
  | { type: "help" }
  | { type: "status-group"; index: number }
  | { type: "go"; href: string }

/** "g" then a letter jumps to a page. */
export const GO_TO: Record<string, { href: string; label: string }> = {
  h: { href: "/home", label: "Home" },
  s: { href: "/schedule", label: "Schedule" },
  t: { href: "/trips", label: "Trips" },
  m: { href: "/map-overview", label: "Map overview" },
  p: { href: "/passengers", label: "Passengers" },
  d: { href: "/drivers", label: "Drivers" },
  v: { href: "/vehicles", label: "Vehicles" },
  r: { href: "/reports", label: "Reports" },
}

const SINGLE: Record<string, ShortcutAction> = {
  n: { type: "new-trip" },
  "/": { type: "search" },
  d: { type: "date" },
  "[": { type: "prev-period" },
  "]": { type: "next-period" },
  t: { type: "today" },
  r: { type: "refresh" },
  "?": { type: "help" },
}

/** The help list, in display order. */
export const SHORTCUT_HELP: { keys: string[]; label: string }[] = [
  { keys: ["N"], label: "New trip" },
  { keys: ["/"], label: "Search this page (or search everything)" },
  { keys: ["⌘", "K"], label: "Search or jump anywhere" },
  { keys: ["D"], label: "Choose dates" },
  { keys: ["["], label: "Previous day / period" },
  { keys: ["]"], label: "Next day / period" },
  { keys: ["T"], label: "Today" },
  { keys: ["R"], label: "Refresh the data" },
  { keys: ["0"], label: "Schedule: all trips" },
  { keys: ["1", "–", "6"], label: "Schedule: unassigned, assigned, will call, in progress, completed, cancelled" },
  ...Object.entries(GO_TO).map(([k, v]) => ({ keys: ["G", k.toUpperCase()], label: `Go to ${v.label}` })),
  { keys: ["?"], label: "Show these shortcuts" },
]

export type KeyInput = {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  /** Tag name of the focused element ("INPUT", "TEXTAREA"...). */
  targetTag?: string | null
  targetEditable?: boolean
  /** True when a dialog, menu or popover is open: shortcuts stay out of its way. */
  overlayOpen?: boolean
}

/** Whether a key press belongs to the focused control rather than to the shortcuts. */
export function isTyping(k: Pick<KeyInput, "targetTag" | "targetEditable">): boolean {
  const tag = (k.targetTag ?? "").toUpperCase()
  return !!k.targetEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"
}

/**
 * The action for a key press. `pendingGo` is true when "g" was the previous
 * key; the result says whether the next key should complete a "g" sequence.
 */
export function resolveShortcut(k: KeyInput, pendingGo: boolean): { action: ShortcutAction | null; pendingGo: boolean } {
  if (k.metaKey || k.ctrlKey || k.altKey || isTyping(k) || k.overlayOpen) return { action: null, pendingGo: false }
  const key = k.key.length === 1 ? k.key.toLowerCase() : k.key
  if (pendingGo) {
    const go = GO_TO[key]
    return { action: go ? { type: "go", href: go.href } : null, pendingGo: false }
  }
  if (key === "g") return { action: null, pendingGo: true }
  if (k.key === "?") return { action: { type: "help" }, pendingGo: false }
  if (/^[0-6]$/.test(key)) return { action: { type: "status-group", index: Number(key) }, pendingGo: false }
  return { action: SINGLE[key] ?? null, pendingGo: false }
}

/** The DOM event components listen to; a listener that acts calls preventDefault() to claim it. */
export const SHORTCUT_EVENT = "portal:shortcut"
