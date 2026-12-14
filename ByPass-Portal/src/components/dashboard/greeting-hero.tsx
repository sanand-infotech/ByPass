"use client"

import { useSyncExternalStore } from "react"
import Link from "next/link"
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  MapPin,
  Moon,
  Sun,
  Wind,
} from "lucide-react"

import { greetingForHour } from "@/lib/dashboard/summary"
import { describeWeather, type CurrentWeather, type WeatherIcon } from "@/lib/weather/codes"

const ICONS: Record<WeatherIcon, typeof Sun> = {
  sun: Sun,
  moon: Moon,
  partly: CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
}

/** Re-renders every 15 seconds so the clock never lags a minute behind. */
const tick = (onChange: () => void) => {
  const id = window.setInterval(onChange, 15_000)
  return () => window.clearInterval(id)
}

function zoneParts(timeZone: string) {
  const now = new Date()
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now)) % 24
  const time = now.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" })
  const date = now.toLocaleDateString("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" })
  const zone =
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")
      ?.value ?? ""
  return `${hour}|${time}|${date}|${zone}`
}

/**
 * Greets in the organization's time zone, with its live clock, location and current weather. The server
 * can't render a ticking clock, so time-dependent text fills in on the client.
 *
 * The location is the organization's saved one, or (until the owner saves it) the viewer's approximate
 * location from their connection, labelled as such.
 */
export function GreetingHero({
  name,
  orgName,
  timeZone,
  place,
  placeIsApprox,
  weather,
  canSetLocation,
  summary,
  children,
}: {
  name: string | null
  orgName: string | null
  timeZone: string
  place: string | null
  placeIsApprox: boolean
  weather: CurrentWeather | null
  canSetLocation: boolean
  /** One line about today, e.g. "4 trips today · 1 needs a driver · next pickup 3:30 PM". */
  summary: string | null
  children?: React.ReactNode
}) {
  const snapshot = useSyncExternalStore(
    tick,
    () => zoneParts(timeZone),
    () => null
  )
  const [hourText, time, date, zoneAbbr] = snapshot ? snapshot.split("|") : [null, null, null, null]
  const greeting = hourText == null ? "Welcome" : greetingForHour(Number(hourText))
  const condition = weather ? describeWeather(weather.code, weather.isDay) : null
  const WeatherGlyph = condition ? ICONS[condition.icon] : CloudSun
  const deg = weather?.temperatureUnit === "celsius" ? "°C" : "°F"

  return (
    <section
      aria-label="Welcome"
      className="surface-elevated bg-card from-primary/12 via-card to-card relative overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-br motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300"
    >
      <div className="grid gap-5 p-5 md:p-6 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center xl:gap-8">
        <div className="min-w-0">
          {orgName ? (
            <p className="text-primary truncate text-xs font-bold tracking-[0.14em] uppercase">{orgName}</p>
          ) : null}
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight md:text-3xl">
            {greeting}
            {name ? `, ${name}` : ""}
          </h1>
          <p className="text-muted-foreground mt-1.5 text-sm" suppressHydrationWarning>
            {date ?? "Today"}
            {summary ? <span className="text-foreground/80"> · {summary}</span> : null}
          </p>
          {children ? <div className="mt-4 flex flex-wrap items-center gap-2">{children}</div> : null}
        </div>

        <div
          className="bg-background/70 grid min-w-0 grid-cols-1 divide-y rounded-xl border backdrop-blur-sm sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:w-[30rem]"
          aria-label="Local time and weather"
        >
          <div className="min-w-0 p-4">
            <p className="text-muted-foreground text-[11px] font-bold tracking-wider uppercase">Local time</p>
            <p className="mt-1.5 text-3xl leading-none font-semibold tracking-tight tabular-nums" suppressHydrationWarning>
              {time ?? "\u00a0"}
              {zoneAbbr ? <span className="text-muted-foreground ml-1.5 text-xs font-medium">{zoneAbbr}</span> : null}
            </p>
            <p className="text-muted-foreground mt-2 flex min-w-0 items-center gap-1 text-xs">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              {place ? (
                <span className="truncate" title={placeIsApprox ? "Approximate, from your connection" : undefined}>
                  {place}
                  {placeIsApprox ? " (approx.)" : ""}
                </span>
              ) : (
                <span className="truncate">{timeZone.replaceAll("_", " ")}</span>
              )}
            </p>
            {canSetLocation && (placeIsApprox || !place) ? (
              <Link href="/settings#organization" className="text-primary mt-1 inline-block text-xs hover:underline">
                Set your organization&apos;s location
              </Link>
            ) : null}
          </div>

          <div className="min-w-0 p-4">
            <p className="text-muted-foreground text-[11px] font-bold tracking-wider uppercase">Weather</p>
            {weather && condition ? (
              <>
                <div className="mt-1.5 flex items-center gap-2.5">
                  <WeatherGlyph className="text-primary size-8 shrink-0" aria-hidden />
                  <p className="text-3xl leading-none font-semibold tabular-nums">
                    {Math.round(weather.temperature)}
                    <span className="text-muted-foreground ml-0.5 text-sm font-medium">{deg}</span>
                  </p>
                </div>
                <p className="mt-2 truncate text-xs font-medium">{condition.label}</p>
                <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
                  {weather.apparent != null ? <span>Feels {Math.round(weather.apparent)}°</span> : null}
                  {weather.high != null && weather.low != null ? (
                    <span>
                      H {Math.round(weather.high)}° · L {Math.round(weather.low)}°
                    </span>
                  ) : null}
                  {weather.windSpeed != null ? (
                    <span className="inline-flex items-center gap-1">
                      <Wind className="size-3" aria-hidden />
                      {Math.round(weather.windSpeed)} {weather.windUnit === "kmh" ? "km/h" : "mph"}
                    </span>
                  ) : null}
                </p>
              </>
            ) : (
              <div className="mt-1.5 flex items-center gap-2.5">
                <WeatherGlyph className="text-muted-foreground/60 size-8 shrink-0" aria-hidden />
                <p className="text-muted-foreground text-xs">
                  {place ? "Weather isn't available right now." : "Weather shows once a location is set."}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
