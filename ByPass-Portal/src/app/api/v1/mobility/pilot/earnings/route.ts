import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute } from "@/lib/mobility/handler"
import { EARNINGS_PERIODS, earningsRange, type EarningsPeriod } from "@/lib/mobility/payments"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

type Totals = {
  trips: number
  gross_paise: number
  commission_paise: number
  net_paise: number
  cash_paise: number
  upi_paise: number
  due_count: number
  due_paise: number
  refunded_paise: number
}

/** The pilot's earnings for today, this week and this month (India time), by when fares were collected. */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const one = req.nextUrl.searchParams.get("period")
    if (one && !EARNINGS_PERIODS.includes(one as EarningsPeriod)) return apiError("Choose today, week or month.", 422, "invalid_input")
    // Pilots only (a suspended pilot still sees what they earned before).
    const role = await ctx.db.from("account_roles").select("role").eq("account_id", ctx.authUserId).eq("role", "pilot").maybeSingle()
    if (role.error) return mobilityDbError(role.error)
    if (!role.data) return apiError("Only pilots have earnings.", 403, "role_required")
    const periods = one ? [one as EarningsPeriod] : [...EARNINGS_PERIODS]
    const out: Record<string, unknown> = {}
    for (const period of periods) {
      const { from, to } = earningsRange(period)
      const { data, error } = await ctx.db.rpc("my_earnings", { p_from: from.toISOString(), p_to: to.toISOString() })
      if (error) return mobilityDbError(error)
      const t = data as Totals
      out[period] = {
        from: from.toISOString(),
        to: to.toISOString(),
        trips: t.trips,
        grossPaise: t.gross_paise,
        commissionPaise: t.commission_paise,
        netPaise: t.net_paise,
        cashPaise: t.cash_paise,
        upiPaise: t.upi_paise,
        dueCount: t.due_count,
        duePaise: t.due_paise,
        refundedPaise: t.refunded_paise,
      }
    }
    return apiOk(out)
  })
}
