"use client"

import { createBrowserClient } from "@supabase/ssr"

import type { Database } from "./database.types"

/**
 * Supabase client for Client Components. Safe to call repeatedly — each call
 * is cheap and they share the same underlying auth storage, but prefer
 * creating one instance per component (e.g. via useMemo) over module-level
 * singletons, which is the pattern @supabase/ssr recommends for the browser
 * client.
 */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}
