import Link from "next/link"
import { ArrowLeft, CalendarClock, MapPinned, ShieldCheck, Wallet } from "lucide-react"

import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { BrandLogo } from "@/components/brand/brand-logo"

const HIGHLIGHTS = [
  { icon: CalendarClock, text: "Book, assign and track today's trips" },
  { icon: MapPinned, text: "See every driver on shift, live" },
  { icon: ShieldCheck, text: "Verify drivers, vehicles and documents" },
  { icon: Wallet, text: "Pay drivers and report to payers" },
]

/**
 * Split layout for the sign-in screens: a plum brand panel on large screens,
 * and the form on the page background. Phones just get the form.
 */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string
  description: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <div className="bg-background grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="bg-ink text-ink-foreground relative isolate m-3 hidden overflow-hidden rounded-[2rem] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden="true" className="bg-ink-glow absolute inset-0 -z-10" />
        <div aria-hidden="true" className="bg-grid-fade absolute inset-0 -z-10" />

        <Link href="/" aria-label="Urbroute home" className="w-fit">
          <BrandLogo onDark className="h-auto w-44" priority />
        </Link>

        <div className="stagger-children max-w-md">
          <p className="text-sidebar-primary text-xs font-bold tracking-[0.18em] uppercase">
            Dispatch console
          </p>
          <h2 className="mt-4 text-4xl leading-[1.1] font-extrabold tracking-tight xl:text-5xl">
            <span className="block text-balance">Every ride on time.</span>
            <span className="text-ink-gradient block pb-1 text-balance">Every trip on record.</span>
          </h2>
          <ul className="mt-10 grid gap-4">
            {HIGHLIGHTS.map((h) => (
              <li key={h.text} className="flex items-center gap-3.5 text-[15px]">
                <span className="text-sidebar-primary flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5">
                  <h.icon className="size-4.5" />
                </span>
                {h.text}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-ink-muted text-sm">
          Drivers use the Urban Route driver app on iOS and Android.
        </p>
      </aside>

      <main className="flex min-h-screen flex-col px-5 py-5 sm:px-8">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm font-medium transition-colors"
          >
            <ArrowLeft className="size-4" />
            Back to site
          </Link>
          <ThemeToggle />
        </div>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="animate-page-enter w-full max-w-sm">
            <Link href="/" aria-label="Urbroute home" className="mb-10 flex justify-center lg:hidden">
              <BrandLogo className="h-auto w-44" priority />
            </Link>
            <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
            <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{description}</p>
            <div className="mt-8">{children}</div>
            {footer ? <div className="mt-8">{footer}</div> : null}
          </div>
        </div>
      </main>
    </div>
  )
}
