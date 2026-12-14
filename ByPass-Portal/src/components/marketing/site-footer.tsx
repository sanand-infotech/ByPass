import Link from "next/link"

import { BrandLogo } from "@/components/brand/brand-logo"

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Platform", href: "/#product" },
      { label: "How it works", href: "/#how-it-works" },
      { label: "Driver app", href: "/#apps" },
      { label: "Urbroute Guide", href: "/guide" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Careers", href: "/careers" },
      { label: "Book a demo", href: "/#contact" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Dispatcher login", href: "/login" },
      { label: "Reset password", href: "/reset-password" },
      { label: "Delete driver account", href: "/account-deletion" },
    ],
  },
]

export function SiteFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="px-2.5 pb-2.5 md:px-4 md:pb-4">
      <div className="bg-ink text-ink-foreground relative isolate overflow-hidden rounded-[1.75rem] md:rounded-[2.25rem]">
        <div aria-hidden="true" className="bg-ink-glow absolute inset-0 -z-10 opacity-50" />
        <div className="mx-auto max-w-6xl px-5 pt-14 pb-8 sm:px-8">
          <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
            <div className="flex flex-col items-center gap-3 text-center md:items-start md:text-left">
              <Link href="/" aria-label="Urbroute home">
                <BrandLogo onDark className="h-auto w-40" />
              </Link>
              <p className="text-ink-muted max-w-xs text-sm leading-relaxed">
                Dispatch, routing and payer-ready trip records for
                non-emergency medical transportation.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-6 md:contents">
              {COLUMNS.map((col) => (
                <div key={col.title} className="flex flex-col gap-2.5">
                  <p className="text-ink-muted text-xs font-bold tracking-[0.14em] uppercase">
                    {col.title}
                  </p>
                  {col.links.map((l) => (
                    <Link
                      key={l.href}
                      href={l.href}
                      className="text-ink-foreground/90 hover:text-sidebar-primary text-sm font-medium transition-colors"
                    >
                      {l.label}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="text-ink-muted mt-12 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-xs sm:flex-row">
            <span>© {year} Urban Route. All rights reserved.</span>
            <span className="flex gap-5">
              <Link href="/terms" className="hover:text-ink-foreground transition-colors">
                Terms &amp; Conditions
              </Link>
              <Link href="/privacy" className="hover:text-ink-foreground transition-colors">
                Privacy Policy
              </Link>
            </span>
          </div>
        </div>
      </div>
    </footer>
  )
}
