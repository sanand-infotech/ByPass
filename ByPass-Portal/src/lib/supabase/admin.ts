import "server-only"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import type { Database } from "@/lib/supabase/database.types"

/**
 * Service-role Supabase client for the few server-side operations that
 * need Auth admin rights (setting app_metadata, changing a password on the
 * user's behalf). The key is a server-only env var; "server-only" makes the
 * build fail if this module is ever pulled into client code. Returns null
 * when the key isn't configured so callers can degrade gracefully.
 */
export function createAdminClient(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
