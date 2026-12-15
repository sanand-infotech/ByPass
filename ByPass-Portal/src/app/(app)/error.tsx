"use client"

import { ErrorPanel } from "@/components/shared/error-panel"

/**
 * Catches errors in any console page (a failed data load, an action that threw), inside the app shell:
 * the sidebar and header stay usable, and Try again re-fetches only the page.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorPanel error={error} retry={retry} />
}
