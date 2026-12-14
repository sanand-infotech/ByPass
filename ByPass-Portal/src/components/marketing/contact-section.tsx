import Link from "next/link"
import { Clock, MonitorPlay, ShieldCheck } from "lucide-react"

import { DemoRequestForm } from "@/components/marketing/demo-request-form"

const POINTS = [
  {
    icon: MonitorPlay,
    title: "A guided tour",
    body: "Dispatch, the driver app, and payments, all walked through with your kind of trips.",
  },
  {
    icon: ShieldCheck,
    title: "Payer and compliance questions",
    body: "Bring the requirements you're working to and we'll show where each one is covered.",
  },
  {
    icon: Clock,
    title: "Here when you need us",
    body: "We're available 24/7 to answer questions about the product.",
  },
]

export function ContactSection() {
  return (
    <section id="contact" className="scroll-mt-20 px-2.5 pb-20 md:px-4 md:pb-28">
      <div className="bg-ink text-ink-foreground relative isolate mx-auto max-w-[1400px] overflow-hidden rounded-[1.75rem] md:rounded-[2.25rem]">
        <div aria-hidden="true" className="bg-ink-glow absolute inset-0 -z-10" />
        <div aria-hidden="true" className="bg-grid-fade absolute inset-0 -z-10 opacity-60" />

        <div className="mx-auto grid max-w-6xl items-start gap-12 px-5 py-16 sm:px-8 md:py-24 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
          <div className="reveal text-center lg:pt-4 lg:text-left">
            <p className="text-sidebar-primary text-xs font-bold tracking-[0.18em] uppercase">Book a demo</p>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-balance md:text-5xl md:leading-[1.08]">
              See Urban Route on <span className="text-ink-gradient">your own trips</span>
            </h2>
            <p className="text-ink-muted mx-auto mt-5 max-w-lg text-base leading-relaxed sm:text-lg lg:mx-0">
              Tell us a little about your operation and we&apos;ll show you how
              dispatchers, drivers and billing work together in one place.
            </p>

            <ul className="mt-10 grid gap-5 text-left">
              {POINTS.map((p) => (
                <li key={p.title} className="flex gap-4">
                  <span className="text-sidebar-primary flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5">
                    <p.icon className="size-5" />
                  </span>
                  <span>
                    <span className="block font-semibold">{p.title}</span>
                    <span className="text-ink-muted block text-sm leading-relaxed">{p.body}</span>
                  </span>
                </li>
              ))}
            </ul>

            <p className="text-ink-muted mt-10 text-sm">
              Already using Urban Route?{" "}
              <Link href="/login" className="text-ink-foreground font-semibold underline underline-offset-4 hover:no-underline">
                Log in to the console
              </Link>
            </p>
          </div>

          <div className="reveal bg-card text-card-foreground relative rounded-3xl p-6 shadow-[0_30px_80px_-20px_oklch(0.1_0.05_292/60%)] sm:p-8">
            <h3 className="text-xl font-bold">Request a demo</h3>
            <p className="text-muted-foreground mt-1 mb-6 text-sm">
              It takes under a minute. We&apos;ll reply by email.
            </p>
            <DemoRequestForm />
          </div>
        </div>
      </div>
    </section>
  )
}
