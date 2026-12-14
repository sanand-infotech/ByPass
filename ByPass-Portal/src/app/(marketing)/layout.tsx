import type { Metadata } from "next"

import { SiteFooter } from "@/components/marketing/site-footer"
import { SiteHeader } from "@/components/marketing/site-header"

// Overrides the root layout's "%s · Urbroute Dispatch" template — that
// suffix is right for the internal console (app/(app)/*, /login) but wrong
// for the public marketing site.
export const metadata: Metadata = {
  title: { template: "%s · Urbroute", default: "Urbroute" },
}

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="marketing-root flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
