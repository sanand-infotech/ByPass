import Link from "next/link"
import { ArrowRight, Check } from "lucide-react"

import { DispatchPreview } from "@/components/marketing/dispatch-preview"
import { Button } from "@/components/ui/button"

const PROOF = [
  "Live GPS tracking",
  "Code-verified pickups",
  "Signatures & time stamps",
]

export function HeroSection() {
  return (
    <section id="home" className="scroll-mt-20 px-2.5 pt-2.5 md:px-4 md:pt-4">
      <div className="bg-ink text-ink-foreground relative isolate overflow-hidden rounded-[1.75rem] md:rounded-[2.25rem]">
        <div aria-hidden="true" className="bg-ink-glow absolute inset-0 -z-10" />
        <div aria-hidden="true" className="bg-grid-fade absolute inset-0 -z-10" />

        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-20 sm:px-8 md:pt-20 lg:grid-cols-[1fr_1.05fr] lg:gap-12 lg:pt-24 lg:pb-28">
          <div className="stagger-children text-center lg:text-left">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-white/85 backdrop-blur lg:mx-0">
              <span className="bg-sidebar-primary size-1.5 rounded-full" />
              Employee transport &amp; everyday rides
            </p>

            <h1 className="mt-6 text-[2.5rem] leading-[1.05] font-extrabold tracking-tight sm:text-6xl lg:text-[3.4rem] xl:text-[3.75rem]">
              <span className="block text-balance">Every ride on time.</span>
              <span className="text-ink-gradient block pb-1 text-balance">Every trip on record.</span>
            </h1>

            <p className="text-ink-muted mx-auto mt-6 max-w-xl text-base leading-relaxed text-pretty sm:text-lg lg:mx-0">
              ByPass brings employee pick-up and drop, dispatch, live driver
              tracking and complete trip records into one console, with the
              ByPass app for drivers and riders on iOS and Android.
            </p>

            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
              <Button
                size="lg"
                asChild
                className="bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 group h-12 w-full rounded-full px-7 text-base font-semibold shadow-[0_10px_30px_-8px_oklch(0.83_0.15_84/60%)] sm:w-auto"
              >
                <Link href="/#contact">
                  Book a demo
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                asChild
                className="h-12 w-full rounded-full border-white/20 bg-white/5 px-7 text-base text-white hover:bg-white/10 hover:text-white sm:w-auto dark:border-white/20 dark:bg-white/5 dark:hover:bg-white/10"
              >
                <Link href="/login">Dispatcher login</Link>
              </Button>
            </div>

            <ul className="text-ink-muted mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm lg:justify-start">
              {PROOF.map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  <Check className="text-sidebar-primary size-4" />
                  {p}
                </li>
              ))}
            </ul>
          </div>

          <DispatchPreview className="mx-auto w-full max-w-xl lg:max-w-none" />
        </div>
      </div>
    </section>
  )
}
