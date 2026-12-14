import { CalendarPlus, ClipboardCheck, Navigation, UserCheck } from "lucide-react"

import { SectionHeading } from "@/components/marketing/section-heading"

const STEPS = [
  {
    icon: CalendarPlus,
    title: "Book",
    body: "Book a trip in seconds or import the day's list. The passenger's address fills itself in, one-way or round trip.",
  },
  {
    icon: UserCheck,
    title: "Assign",
    body: "Pick a driver and they're notified on their phone straight away, with pickup time, address and passenger details.",
  },
  {
    icon: Navigation,
    title: "Ride",
    body: "Drivers confirm each pickup with a one-time code while GPS records the route. Dispatch sees every vehicle live.",
  },
  {
    icon: ClipboardCheck,
    title: "Close out",
    body: "Time stamps, signatures and mileage land on the trip record, ready for payers and for paying your drivers.",
  },
]

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="bg-surface-sunken border-border/60 scroll-mt-20 border-y py-20 md:py-28"
    >
      <div className="mx-auto max-w-6xl px-4 md:px-6">
        <SectionHeading
          eyebrow="How it works"
          title="From booking to billing in four steps"
          description="The same trip record follows the ride from the moment it's booked to the moment it's paid, so nothing is typed twice."
        />

        <ol className="relative mt-16 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {/* Runs from the first step's icon to the last one's (4 columns, 1.5rem gaps). */}
          <span
            aria-hidden="true"
            className="border-primary/30 absolute top-7 left-7 right-[calc((100%-4.5rem)/4-1.75rem)] hidden border-t-2 border-dashed lg:block"
          />
          {STEPS.map((s, i) => (
            <li key={s.title} className="reveal relative flex flex-col items-center text-center lg:items-start lg:text-left">
              <span className="bg-card ring-surface-sunken relative flex size-14 items-center justify-center rounded-2xl border shadow-sm ring-8">
                <s.icon className="text-primary size-6" />
                <span className="bg-sidebar-primary text-sidebar-primary-foreground absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full text-xs font-bold">
                  {i + 1}
                </span>
              </span>
              <h3 className="mt-6 text-lg font-bold">{s.title}</h3>
              <p className="text-muted-foreground mt-2 max-w-xs text-sm leading-relaxed">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
