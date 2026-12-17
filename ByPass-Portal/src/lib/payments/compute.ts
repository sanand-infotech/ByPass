import "server-only"

import {
  calculateTripPayment,
  mapTripRowToPaymentInput,
  resolvePaymentProfile,
  type PaymentCalculation,
  type PaymentTripInput,
} from "@/lib/payments/calculator"
import { resolveRevenueRates, tripRevenue, type TripRevenue } from "@/lib/payments/revenue"
import { getDispatchRules, getFundingSourceRules } from "@/lib/data/dispatch-settings"
import type { PaymentProfile, PaymentSettings } from "@/lib/data/payments"
import type { createClient } from "@/lib/supabase/server"

type Supabase = Awaited<ReturnType<typeof createClient>>

/** `revenue` is what the payer pays for the trip (basis "none" when no price is known). */
export type ComputedTrip = { trip: PaymentTripInput; calc: PaymentCalculation; revenue: TripRevenue }

/**
 * The driver pay for each trip row (`select *` rows of trips), exactly as the pay run calculates it:
 * the profile that matches the trip (vehicle, driver, default), and the trip revenue for revenue-share
 * profiles (the trip's own rates, else its funding source's, else the org's).
 */
export async function computeTripPayments(
  supabase: Supabase,
  orgId: number,
  tripRows: Array<Record<string, unknown>>,
  settings: PaymentSettings | null,
  profiles: PaymentProfile[]
): Promise<ComputedTrip[]> {
  if (tripRows.length === 0) return []
  const sourceIds = [...new Set(tripRows.map((r) => Number(r.funding_source)).filter((id) => Number.isFinite(id) && id > 0))]
  const [vehiclesRes, fundingSources, dispatchRules] = await Promise.all([
    supabase.from("vehicles").select("id, driver_id").eq("org_id", orgId),
    getFundingSourceRules(supabase, orgId, sourceIds),
    getDispatchRules(supabase, orgId),
  ])
  if (vehiclesRes.error) throw new Error("Couldn't load vehicles.")

  const vehicleByDriver = new Map<number, number | null>()
  for (const v of vehiclesRes.data ?? []) {
    if (v.driver_id != null) vehicleByDriver.set(v.driver_id, v.id)
  }
  const orgDefaultRates = { baseRate: dispatchRules.defaultBaseRate, perMileRate: dispatchRules.defaultPerMileRate }

  const out: ComputedTrip[] = []
  for (const row of tripRows) {
    const input = mapTripRowToPaymentInput(row, { vehicleId: vehicleByDriver.get(Number(row.driver_id)) ?? null })
    if (!input) continue
    const profile = resolvePaymentProfile(profiles, input, settings?.default_profile_id)
    const source = fundingSources.get(Number(row.funding_source)) ?? null
    const rates = resolveRevenueRates({ fixedCharges: row.fixed_charges, chargesPerMile: row.charges_per_mile }, source, orgDefaultRates)
    const legs = input.inbound ? [input.outbound, input.inbound] : [input.outbound]
    const revenue = tripRevenue(legs, rates, input.cancelled)
    out.push({ trip: input, calc: calculateTripPayment(input, profile, revenue), revenue })
  }
  return out
}
