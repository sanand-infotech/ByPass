import type { Metadata } from "next"
import Link from "next/link"

import { DriverLogDocument } from "@/components/reports/driver-log-document"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { serverToday } from "@/lib/data/dashboard"
import { getDriverLog } from "@/lib/data/driver-log"

export const metadata: Metadata = { title: "Driver Log" }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS_ALL_DRIVERS = 31

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

/** Printable driver trip logs (Reports → Trip Report → Driver log PDF). */
export default async function DriverLogPage({ searchParams }: PageProps<"/print/driver-log">) {
  const user = await requireCurrentUser()
  const sp = await searchParams
  const { dateStr: today } = serverToday()
  const fromRaw = one(sp.from) ?? ""
  const toRaw = one(sp.to) ?? ""
  const from = DATE.test(fromRaw) ? fromRaw : today
  const to = DATE.test(toRaw) && toRaw >= from ? toRaw : from
  const driverId = Number(one(sp.driver)) || undefined
  const passengerId = Number(one(sp.passenger)) || undefined
  const fundingSourceId = Number(one(sp.source)) || undefined
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

  const back = (
    <Link href={`/reports?tab=trips&from=${from}&to=${to}`} className="text-sm text-blue-700 underline">
      Back to reports
    </Link>
  )
  if (!user.orgId) {
    return <main className="p-8 text-sm">Your account isn&apos;t linked to an organization. {back}</main>
  }
  if (!driverId && days > MAX_DAYS_ALL_DRIVERS) {
    return (
      <main className="mx-auto max-w-xl space-y-3 p-8 text-sm">
        <h1 className="text-lg font-semibold">Pick a shorter period</h1>
        <p>Driver logs for all drivers cover up to {MAX_DAYS_ALL_DRIVERS} days at a time. Choose one driver, or a shorter period.</p>
        {back}
      </main>
    )
  }

  const { sheets, truncated, timeZone } = await getDriverLog(user.orgId, { from, to, driverId, passengerId, fundingSourceId })
  return (
    <DriverLogDocument
      orgName={user.org?.name ?? "Your organization"}
      from={from}
      to={to}
      sheets={sheets}
      truncated={truncated}
      timeZone={timeZone}
      backHref={`/reports?tab=trips&from=${from}&to=${to}${driverId ? `&driver=${driverId}` : ""}`}
    />
  )
}
