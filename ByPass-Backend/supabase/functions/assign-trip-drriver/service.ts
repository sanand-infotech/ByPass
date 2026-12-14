import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

interface AssignTripInput {
  driverId: number;
  tripId: number;
}

export async function assignTripDriver(
  client: SupabaseClient,
  { driverId, tripId }: AssignTripInput,
): Promise<void> {
  const { error } = await client
    .from("trips")
    .update({ driver_id: driverId })
    .eq("id", tripId);

  if (error) {
    throw error;
  }
}
