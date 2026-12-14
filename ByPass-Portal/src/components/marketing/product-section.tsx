import {
  BadgeCheck,
  CalendarClock,
  Clock3,
  FileCheck2,
  FileClock,
  FileWarning,
  Gauge,
  KeyRound,
  MapPin,
  MapPinned,
  PenLine,
  Plug,
  ShieldCheck,
  Upload,
  Wallet,
} from "lucide-react"

import { SectionHeading } from "@/components/marketing/section-heading"
import { cn } from "@/lib/utils"

function FeatureCard({
  icon: Icon,
  title,
  body,
  className,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  body: string
  className?: string
  children?: React.ReactNode
}) {
  return (
    <article
      className={cn(
        "reveal bg-card hover-lift group relative flex flex-col overflow-hidden rounded-3xl border p-6 sm:p-7",
        className
      )}
    >
      <span className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
        <Icon className="size-5" />
      </span>
      <h3 className="mt-5 text-lg font-bold tracking-tight">{title}</h3>
      <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{body}</p>
      {children ? <div className="mt-6 flex-1" aria-hidden="true">{children}</div> : null}
    </article>
  )
}

const BOARD = [
  { col: "Pending", tone: "bg-warning", trips: [["07:45", "Shift A"], ["09:15", "Office"]] },
  { col: "Assigned", tone: "bg-primary", trips: [["08:00", "Rehab"], ["08:30", "Hospital"], ["11:00", "Pharmacy"]] },
  { col: "On the road", tone: "bg-info", trips: [["07:30", "Cardiology"]] },
]

function DispatchBoard() {
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {BOARD.map((c) => (
        <div key={c.col} className="bg-surface-sunken/70 rounded-xl border p-2.5">
          <p className="text-muted-foreground flex items-center gap-1.5 truncate text-[11px] font-semibold">
            <span className={cn("size-1.5 shrink-0 rounded-full", c.tone)} />
            {c.col}
          </p>
          <div className="mt-2 grid gap-1.5">
            {c.trips.map(([time, place]) => (
              <span
                key={time}
                className="bg-card rounded-lg border px-2 py-1.5 text-[11px] leading-tight shadow-xs"
              >
                <span className="block font-mono font-semibold tabular-nums">{time}</span>
                <span className="text-muted-foreground block truncate">{place}</span>
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function MiniMap() {
  return (
    <div className="bg-surface-sunken relative h-36 overflow-hidden rounded-2xl border">
      <svg viewBox="0 0 240 144" className="absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice">
        <g className="stroke-border" strokeWidth="7" fill="none" strokeLinecap="round">
          <path d="M-10 40 H250" />
          <path d="M-10 104 H250" />
          <path d="M70 -10 V160" />
          <path d="M170 -10 V160" />
          <path d="M-10 150 L110 -10" />
        </g>
        <path
          d="M30 104 H70 V40 H170 V80"
          fill="none"
          className="stroke-primary animate-route"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {[
        { left: "12%", top: "72%" },
        { left: "70%", top: "55%" },
        { left: "44%", top: "26%" },
      ].map((p, i) => (
        <span key={i} className="absolute -translate-x-1/2 -translate-y-1/2" style={p}>
          <span className="relative flex size-3.5">
            <span className="bg-primary/40 absolute inline-flex size-full animate-ping rounded-full" style={{ animationDelay: `${i * 0.5}s` }} />
            <span className="bg-primary ring-card relative inline-flex size-3.5 rounded-full ring-2" />
          </span>
        </span>
      ))}
      <span className="bg-card absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm">
        <span className="bg-success size-1.5 rounded-full" />
        3 drivers on shift
      </span>
    </div>
  )
}

function ProofList() {
  const items = [
    { icon: KeyRound, label: "Pickup code verified" },
    { icon: MapPin, label: "GPS route recorded" },
    { icon: PenLine, label: "Passenger signature" },
    { icon: Clock3, label: "Drop-off time stamped" },
  ]
  return (
    <ul className="grid gap-2">
      {items.map(({ icon: Icon, label }) => (
        <li key={label} className="bg-surface-sunken/70 flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium">
          <Icon className="text-muted-foreground size-3.5" />
          <span className="flex-1">{label}</span>
          <BadgeCheck className="text-success size-4" />
        </li>
      ))}
    </ul>
  )
}

function DocumentList() {
  const docs = [
    { icon: FileCheck2, label: "Driver's licence", state: "Approved", tone: "text-success" },
    { icon: FileClock, label: "Insurance", state: "In review", tone: "text-info" },
    { icon: FileWarning, label: "Registration", state: "Expires soon", tone: "text-warning" },
  ]
  return (
    <ul className="grid gap-2">
      {docs.map(({ icon: Icon, label, state, tone }) => (
        <li key={label} className="bg-surface-sunken/70 flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs">
          <Icon className={cn("size-4", tone)} />
          <span className="flex-1 font-medium">{label}</span>
          <span className={cn("font-semibold", tone)}>{state}</span>
        </li>
      ))}
    </ul>
  )
}

function OdometerCard() {
  return (
    <div className="bg-surface-sunken/70 rounded-2xl border p-4">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">Van 12</span>
        <span className="text-muted-foreground">Today&apos;s shift</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="bg-card rounded-lg border px-2.5 py-2">
          <p className="text-muted-foreground text-[10px] font-medium uppercase">Pull-out</p>
          <p className="font-mono font-semibold tabular-nums">48,210</p>
        </div>
        <div className="bg-card rounded-lg border px-2.5 py-2">
          <p className="text-muted-foreground text-[10px] font-medium uppercase">Pull-in</p>
          <p className="font-mono font-semibold tabular-nums">48,346</p>
        </div>
      </div>
      <p className="text-primary mt-3 text-xs font-semibold">136 miles driven this shift</p>
    </div>
  )
}

function PayoutBars() {
  // Decorative single-hue bars, not data.
  const heights = [42, 58, 50, 72, 64, 86, 70]
  return (
    <div className="bg-surface-sunken/70 flex h-28 items-end gap-2 rounded-2xl border px-4 pt-4 pb-3">
      {heights.map((h, i) => (
        <span
          key={i}
          className={cn("flex-1 rounded-t-[4px]", i === 5 ? "bg-primary" : "bg-primary/30")}
          style={{ height: `${h}%` }}
        />
      ))}
    </div>
  )
}

function ApiSnippet() {
  return (
    <div className="bg-ink text-ink-foreground overflow-hidden rounded-2xl font-mono text-[11px] leading-relaxed">
      <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2">
        <span className="size-2 rounded-full bg-white/20" />
        <span className="size-2 rounded-full bg-white/20" />
        <span className="size-2 rounded-full bg-white/20" />
      </div>
      <pre className="overflow-x-auto px-4 py-3">
        <span className="text-sidebar-primary">POST</span> /api/v1/trips{"\n"}
        <span className="text-ink-muted">{"{"}</span>{"\n"}
        {"  "}<span className="text-[oklch(0.8_0.1_300)]">&quot;passengerId&quot;</span>: 2,{"\n"}
        {"  "}<span className="text-[oklch(0.8_0.1_300)]">&quot;tripDate&quot;</span>: <span className="text-[oklch(0.82_0.12_150)]">&quot;2026-12-20&quot;</span>,{"\n"}
        {"  "}<span className="text-[oklch(0.8_0.1_300)]">&quot;tripType&quot;</span>: <span className="text-[oklch(0.82_0.12_150)]">&quot;round&quot;</span>{"\n"}
        <span className="text-ink-muted">{"}"}</span>
      </pre>
    </div>
  )
}

export function ProductSection() {
  return (
    <section id="product" className="scroll-mt-20 py-20 md:py-28">
      <div className="mx-auto max-w-6xl px-4 md:px-6">
        <SectionHeading
          eyebrow="Platform"
          title="Everything your transport runs on"
          description="From the first booking to the final payout, every step lives in one system that dispatchers, drivers and your billing team share."
        />

        <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-6">
          <FeatureCard
            icon={CalendarClock}
            title="Dispatch and scheduling"
            body="Book one-way or round trips in seconds, see what still needs a driver, and assign it. The driver gets the trip on their phone straight away."
            className="md:col-span-2 lg:col-span-4"
          >
            <DispatchBoard />
          </FeatureCard>

          <FeatureCard
            icon={MapPinned}
            title="Live fleet map"
            body="Every driver on shift, on one map, updated as they move."
            className="lg:col-span-2"
          >
            <MiniMap />
          </FeatureCard>

          <FeatureCard
            icon={ShieldCheck}
            title="Proof of service"
            body="GPS, time stamps, pickup codes and passenger signatures are captured on every trip, so every trip can be checked later."
            className="lg:col-span-2"
          >
            <ProofList />
          </FeatureCard>

          <FeatureCard
            icon={FileCheck2}
            title="Driver onboarding"
            body="Review licences and documents in one queue, and see expiring paperwork before it becomes a problem."
            className="lg:col-span-2"
          >
            <DocumentList />
          </FeatureCard>

          <FeatureCard
            icon={Gauge}
            title="Fleet and mileage"
            body="Odometer readings at every pull-out and pull-in, per vehicle, with registration expiry tracking."
            className="md:col-span-2 lg:col-span-2"
          >
            <OdometerCard />
          </FeatureCard>

          <FeatureCard
            icon={Wallet}
            title="Driver pay and reports"
            body="Run driver payments, check earnings and pull funding-source reports from the same trip data. No re-keying."
            className="lg:col-span-3"
          >
            <PayoutBars />
          </FeatureCard>

          <FeatureCard
            icon={Plug}
            title="Import and API"
            body="Bring trips and passengers in from a spreadsheet, or connect your own systems through the documented REST API."
            className="lg:col-span-3"
          >
            <div className="grid gap-2.5">
              <ApiSnippet />
              <p className="text-muted-foreground flex items-center gap-2 text-xs">
                <Upload className="size-3.5" />
                CSV import for trips and passengers
              </p>
            </div>
          </FeatureCard>
        </div>
      </div>
    </section>
  )
}
