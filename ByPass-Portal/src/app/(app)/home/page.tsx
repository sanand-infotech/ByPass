import Link from "next/link"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { CalendarClock, MapPin } from "lucide-react"

import { Button } from "@/components/ui/button"

import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DriverStatusCard } from "@/components/dashboard/driver-status-card"
import { GreetingHero } from "@/components/dashboard/greeting-hero"
import { AttentionCard, EarningsCard, HighlightsCard, TodayCard } from "@/components/dashboard/home-sections"
import { KpiRow } from "@/components/dashboard/kpi-row"
import { RangeSwitch } from "@/components/dashboard/range-switch"
import { TripsByDriverChart } from "@/components/dashboard/trips-by-driver-chart"
import { TripsTrendChart } from "@/components/dashboard/trips-trend-chart"
import { requireCurrentUser } from "@/lib/auth/current-user"
import {
  getDriverStatusCounts,
  getNextPickups,
  getTodaySnapshot,
  getTripsByDriver,
  getTripsTrend,
  serverToday,
} from "@/lib/data/dashboard"
import {
  getAttentionBlock,
  getEarningsBlock,
  getKpiBlock,
  getLastCompletedTrip,
  getShiftBlock,
  getTodayBreakdown,
} from "@/lib/data/dashboard-extras"
import { firstName } from "@/lib/dashboard/summary"
import { getOrgMetrics } from "@/lib/data/org-metrics"
import { getOrgProfile } from "@/lib/data/org-profile"
import { getCurrentWeather } from "@/lib/data/weather"
import { approxLocationFromHeaders } from "@/lib/weather/approx-location"
import { placeLabel } from "@/lib/weather/codes"

export const metadata: Metadata = { title: "Home" }

function parseRange(value: string | string[] | undefined): 7 | 30 | 90 {
  const n = Number(Array.isArray(value) ? value[0] : value)
  return n === 7 || n === 90 ? n : 30
}

export default async function HomePage({ searchParams }: PageProps<"/home">) {
  const user = await requireCurrentUser()
  const params = await searchParams
  const range = parseRange(params.range)

  if (!user.orgId) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold">No organization yet</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Your account isn&apos;t linked to an organization, so there&apos;s
            no dispatch data to show. Contact your administrator to get
            assigned to one.
          </p>
        </div>
      </div>
    )
  }

  const orgId = user.orgId
  const todayP = getTodaySnapshot(orgId)
  // Clock, location and weather for the welcome card (weather is cached for 15 minutes; never blocks Home).
  // Until the owner saves the organization's location, the viewer's approximate one (from Vercel's IP
  // geolocation headers) stands in, so the weather still shows.
  const requestHeaders = await headers()
  const approx = approxLocationFromHeaders((name) => requestHeaders.get(name))
  const heroP = Promise.all([getOrgProfile(orgId), getOrgMetrics(orgId)]).then(async ([org, metrics]) => {
    const saved = org?.latitude != null && org.longitude != null
    const coords = saved ? { latitude: org.latitude!, longitude: org.longitude! } : approx
    const place = saved
      ? org.city
        ? placeLabel({ city: org.city, region: org.region, country: org.country })
        : null
      : approx?.city
        ? placeLabel({ city: approx.city, region: approx.region, country: approx.country })
        : null
    return {
      org,
      place,
      placeIsApprox: !saved && !!approx,
      weather: coords ? await getCurrentWeather(coords.latitude, coords.longitude, metrics.distanceUnit) : null,
    }
  })
  const [driverStatus, pickups, trend, byDriver, breakdown, earnings, shifts, lastTrip, attention, kpis] =
    await Promise.all([
      getDriverStatusCounts(user.orgId),
      getNextPickups(user.orgId),
      getTripsTrend(user.orgId, range),
      getTripsByDriver(user.orgId, range),
      getTodayBreakdown(user.orgId),
      getEarningsBlock(user.orgId),
      getShiftBlock(user.orgId),
      getLastCompletedTrip(user.orgId),
      getAttentionBlock(user.orgId, todayP),
      getKpiBlock(user.orgId),
    ])
  const hero = await heroP

  // Next trip: the first one still ahead of the current time (or without a fixed time).
  const { timeStr } = serverToday()
  const nextTrip =
    pickups.find((p) => p.status === "pending" && (p.time == null || p.time >= timeStr)) ?? null

  const summary = todaySummary(breakdown.data.total, nextTrip, pickups.filter((p) => !p.driverName).length)

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-5 p-4 md:gap-6 md:p-6">
      <GreetingHero
        name={firstName(user.name, user.email)}
        orgName={hero.org?.name ?? user.org?.name ?? null}
        timeZone={hero.org?.timeZone ?? "UTC"}
        place={hero.place}
        placeIsApprox={hero.placeIsApprox}
        weather={hero.weather}
        canSetLocation={user.isOrgAdmin}
        summary={summary}
      >
        <Button size="sm" asChild>
          <Link href="/schedule">
            <CalendarClock className="mr-1.5 size-3.5" />
            Open Schedule
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/map-overview">
            <MapPin className="mr-1.5 size-3.5" />
            Live Map
          </Link>
        </Button>
      </GreetingHero>

      <KpiRow block={kpis} metrics={await getOrgMetrics(user.orgId)} />

      {/* Two independent columns on wide screens, so a long list on one side never leaves a gap on the
          other. On phones it is one column: today, what needs attention, then drivers and the chart. */}
      <div className="flex flex-col gap-4 xl:grid xl:grid-cols-3 xl:items-start">
        <div className="contents xl:col-span-2 xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <div className="order-1 min-w-0">
            <TodayCard block={breakdown} pickups={pickups} />
          </div>
          <Card className="order-4 gap-4">
            <CardHeader>
              <CardTitle>Trips booked</CardTitle>
              <CardAction>
                <RangeSwitch current={range} />
              </CardAction>
            </CardHeader>
            <CardContent>
              {trend.points.some((p) => p.count > 0) ? (
                <TripsTrendChart points={trend.points} />
              ) : (
                <div className="text-muted-foreground flex h-[220px] flex-col items-center justify-center gap-1 text-center text-sm">
                  <p>No trips with an appointment date in the last {range} days.</p>
                  {trend.dataRange ? (
                    <p className="text-xs">
                      This org&apos;s trips are dated {trend.dataRange.min} to{" "}
                      {trend.dataRange.max} — try a wider range.
                    </p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <div className="order-2 min-w-0">
            <AttentionCard block={attention} />
          </div>
          <div className="order-3 min-w-0">
            <DriverStatusCard counts={driverStatus} shifts={shifts} />
          </div>
        </div>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <EarningsCard block={earnings} />
        <HighlightsCard next={nextTrip} last={lastTrip} />
        <Card className="gap-4 md:col-span-2 xl:col-span-1">
          <CardHeader>
            <CardTitle>Trips by driver</CardTitle>
          </CardHeader>
          <CardContent>
            {byDriver.length > 0 ? (
              <TripsByDriverChart data={byDriver} />
            ) : (
              <p className="text-muted-foreground flex h-[160px] items-center justify-center text-center text-sm">
                No assigned trips in the last {range} days.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function formatClock(time: string) {
  const [h, m] = time.split(":")
  const hour = Number(h)
  return `${hour % 12 === 0 ? 12 : hour % 12}:${m} ${hour >= 12 ? "PM" : "AM"}`
}

/** "4 trips today · 1 needs a driver · next pickup 3:30 PM" */
function todaySummary(total: number, next: { time: string | null } | null, unassigned: number): string {
  if (total === 0) return "No trips scheduled today"
  const parts = [`${total} trip${total === 1 ? "" : "s"} today`]
  if (unassigned > 0) parts.push(`${unassigned} need${unassigned === 1 ? "s" : ""} a driver`)
  if (next?.time) parts.push(`next pickup ${formatClock(next.time)}`)
  return parts.join(" · ")
}
