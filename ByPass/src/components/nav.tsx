"use client"

import { BadgeCheck, Building2, CalendarPlus, IndianRupee, KeyRound, LayoutDashboard, LifeBuoy, ReceiptIndianRupee, Route, Users, Wallet } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/cn"

const ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/organizations", label: "Organisations", icon: Building2 },
  { href: "/trips", label: "All trips", icon: Route },
  { href: "/trips/new", label: "Book a trip", icon: CalendarPlus },
  { href: "/pilots", label: "Pilot reviews", icon: BadgeCheck },
  { href: "/people", label: "Pilots & passengers", icon: Users },
  { href: "/fares", label: "Fares", icon: IndianRupee },
  { href: "/payments", label: "Payments", icon: Wallet },
  { href: "/tickets", label: "Tickets", icon: LifeBuoy },
  { href: "/billing", label: "Billing", icon: ReceiptIndianRupee },
  { href: "/account", label: "My password", icon: KeyRound },
]

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/"
  if (href === "/trips") return pathname === "/trips"
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function Nav() {
  const pathname = usePathname()
  return (
    <nav className="grid gap-1">
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
            )}
          >
            <Icon className={cn("size-4", active ? "text-amber" : "")} aria-hidden />
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
