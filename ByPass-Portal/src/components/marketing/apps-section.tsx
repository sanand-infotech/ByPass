import Image from "next/image"
import Link from "next/link"
import { Check, Monitor, Smartphone } from "lucide-react"

import { SectionHeading } from "@/components/marketing/section-heading"

const DRIVER_APP = [
  "Today's trips with navigation and pickup codes",
  "Pull-out and pull-in with odometer readings",
  "Passenger signatures captured at drop-off",
  "Earnings, documents and support tickets in one place",
]

const CONSOLE = [
  "Dispatch, schedule and live map",
  "Driver, vehicle and passenger records",
  "Payments, reports and imports",
]

export function AppsSection() {
  return (
    <section id="apps" className="scroll-mt-20 py-20 md:py-28">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 md:px-6 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHeading
            align="left"
            eyebrow="Driver app"
            title="Built for the people behind the wheel"
            description="Drivers get a native app for iOS and Android that stays in sync with dispatch, so a change in the office shows up on the road in seconds."
            className="mx-auto text-center lg:mx-0 lg:text-left"
          />

          <div className="reveal mt-10 grid gap-4 sm:grid-cols-2">
            <div className="bg-card rounded-2xl border p-5">
              <p className="flex items-center gap-2 text-sm font-bold">
                <Smartphone className="text-primary size-4" />
                Driver app
              </p>
              <ul className="mt-3 grid gap-2">
                {DRIVER_APP.map((f) => (
                  <li key={f} className="text-muted-foreground flex gap-2 text-sm leading-snug">
                    <Check className="text-success mt-0.5 size-4 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-card rounded-2xl border p-5">
              <p className="flex items-center gap-2 text-sm font-bold">
                <Monitor className="text-primary size-4" />
                Dispatch console
              </p>
              <ul className="mt-3 grid gap-2">
                {CONSOLE.map((f) => (
                  <li key={f} className="text-muted-foreground flex gap-2 text-sm leading-snug">
                    <Check className="text-success mt-0.5 size-4 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/login"
                className="text-primary mt-4 inline-flex text-sm font-semibold underline-offset-4 hover:underline"
              >
                Open the console →
              </Link>
            </div>
          </div>

          <div className="reveal mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            {/* The App Store badge has never linked anywhere, in the original
                site either — kept as a plain (non-clickable) image rather than
                inventing a destination. */}
            <Image src="/marketing/appstore.png" alt="Download on the App Store" width={135} height={45} />
            <Link
              href="https://play.google.com/store/apps/dev?id=9033867534663714293"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-opacity hover:opacity-85"
            >
              <Image src="/marketing/playstore.png" alt="Get it on Google Play" width={152} height={52} />
            </Link>
          </div>
        </div>

        <div className="reveal relative flex justify-center">
          <div
            aria-hidden="true"
            className="bg-ink absolute inset-x-6 inset-y-10 -z-10 rounded-[2.5rem] sm:inset-x-10"
          />
          <div aria-hidden="true" className="bg-ink-glow absolute inset-x-6 inset-y-10 -z-10 rounded-[2.5rem] sm:inset-x-10" />
          <Image
            src="/marketing/hero.png"
            alt="A driver's route shown on a phone, with the vehicle on its way to the pickup"
            width={512}
            height={419}
            className="animate-float relative h-auto w-full max-w-md drop-shadow-2xl"
          />
        </div>
      </div>
    </section>
  )
}
