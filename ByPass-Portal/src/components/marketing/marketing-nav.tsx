"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Menu } from "lucide-react"

import { BrandLogo } from "@/components/brand/brand-logo"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

export const MARKETING_NAV_LINKS = [
  { label: "Product", href: "/#product" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Driver app", href: "/#apps" },
  { label: "Guide", href: "/guide" },
  { label: "Careers", href: "/careers" },
] as const

export function MarketingNavLinks() {
  const pathname = usePathname()

  return (
    <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
      {MARKETING_NAV_LINKS.map((link) => {
        const active =
          !link.href.startsWith("/#") && (pathname === link.href || pathname.startsWith(`${link.href}/`))
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-full px-3.5 py-2 text-sm font-medium transition-colors",
              active
                ? "text-foreground bg-accent"
                : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
            )}
          >
            {link.label}
          </Link>
        )
      })}
    </nav>
  )
}

export function MarketingMobileNav() {
  const [open, setOpen] = useState(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu">
          <Menu className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-76">
        <SheetHeader className="border-b pb-4">
          <SheetTitle className="flex items-center">
            <BrandLogo className="h-auto w-36" />
          </SheetTitle>
        </SheetHeader>
        <nav aria-label="Main" className="flex flex-col gap-1 px-4">
          {MARKETING_NAV_LINKS.map((link) => (
            <SheetClose asChild key={link.href}>
              <Link
                href={link.href}
                className="hover:bg-accent rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors"
              >
                {link.label}
              </Link>
            </SheetClose>
          ))}
          <div className="mt-4 grid gap-2.5 border-t pt-4">
            <SheetClose asChild>
              <Button size="lg" asChild>
                <Link href="/#contact">Book a demo</Link>
              </Button>
            </SheetClose>
            <SheetClose asChild>
              <Button variant="outline" size="lg" asChild>
                <Link href="/login">Log in</Link>
              </Button>
            </SheetClose>
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  )
}
