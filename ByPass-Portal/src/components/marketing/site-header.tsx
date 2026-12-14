import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { BrandLogo } from "@/components/brand/brand-logo"
import {
  MarketingMobileNav,
  MarketingNavLinks,
} from "@/components/marketing/marketing-nav"
import { Button } from "@/components/ui/button"

export function SiteHeader() {
  return (
    <header className="bg-background/75 border-border/50 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-40 border-b backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 md:px-6">
        <Link href="/" className="flex shrink-0 items-center" aria-label="Urbroute home">
          <BrandLogo className="h-auto w-36 sm:w-40" priority />
        </Link>

        <MarketingNavLinks />

        <div className="hidden items-center gap-2 lg:flex">
          <ThemeToggle />
          <Button variant="ghost" asChild>
            <Link href="/login">Log in</Link>
          </Button>
          <Button asChild className="group">
            <Link href="/#contact">
              Book a demo
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </Button>
        </div>

        <div className="flex items-center gap-1.5 lg:hidden">
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link href="/#contact">Book a demo</Link>
          </Button>
          <ThemeToggle />
          <MarketingMobileNav />
        </div>
      </div>
    </header>
  )
}
