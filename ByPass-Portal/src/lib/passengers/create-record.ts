import { randomUUID } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import type { Database } from "@/lib/supabase/database.types"

/**
 * A passenger's `users` row plus `passengers` row. Shared by POST /api/v1/passengers (the org's own
 * session, under RLS) and the ByPass root console (service role, any organisation), so both create
 * identical records.
 */
export const createPassengerSchema = z.object({
  name: z.string().trim().min(1, "Enter the passenger's name"),
  mobile: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
  clientCode: z.string().nullable().optional(),
  address: z.record(z.string(), z.unknown()).nullable().optional(),
  comment: z.string().nullable().optional(),
  isActive: z.boolean().optional().default(true),
})

export type CreatePassengerInput = z.infer<typeof createPassengerSchema>

export type CreatedPassenger = Record<string, unknown> & {
  id: number
  name: string
  email: string | null
  mobile: string | null
  address: Record<string, unknown> | null
}

export async function createPassengerRecord(
  client: SupabaseClient<Database>,
  orgId: number,
  v: CreatePassengerInput
): Promise<{ ok: true; passenger: CreatedPassenger } | { ok: false; error: string }> {
  const passengerUuid = randomUUID()

  const { error: userErr } = await client.from("users").insert({
    uuid: passengerUuid,
    org_id: orgId,
    name: v.name,
    mobile: v.mobile ?? null,
    email: v.email ?? null,
    address: v.address ?? null,
    user_type: "passenger",
    is_active: v.isActive,
  } as never)
  if (userErr) return { ok: false, error: userErr.message }

  const { data: passenger, error: passErr } = await client
    .from("passengers")
    .insert({
      uuid: passengerUuid,
      org_id: orgId,
      client_code: v.clientCode ?? null,
      comment: v.comment ?? null,
      is_active: v.isActive,
    } as never)
    .select("*")
    .single()

  if (passErr || !passenger) {
    await client.from("users").delete().eq("uuid", passengerUuid)
    return { ok: false, error: passErr?.message ?? "Could not save the passenger." }
  }

  return {
    ok: true,
    passenger: {
      ...(passenger as Record<string, unknown> & { id: number }),
      name: v.name,
      email: v.email ?? null,
      mobile: v.mobile ?? null,
      address: v.address ?? null,
    },
  }
}
