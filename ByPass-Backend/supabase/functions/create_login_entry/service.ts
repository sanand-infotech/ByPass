import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export interface LoginEntry {
  userId: unknown;
  orgId: unknown;
  latLon: unknown;
  ipAddress: string | null;
}

export type LoginEntryService = (entry: LoginEntry) => Promise<unknown>;

export function createLoginEntryService(
  client: SupabaseClient,
): LoginEntryService {
  return async ({ userId, orgId, latLon, ipAddress }) => {
    const result = await client.from("login_history").insert({
      user_id: userId,
      org_id: orgId,
      ip_address: ipAddress,
      location: latLon,
    });
    if (result.error) {
      throw result.error;
    }
    return result;
  };
}
