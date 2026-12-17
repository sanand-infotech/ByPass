import { redirect } from "next/navigation"
import type { ReactNode } from "react"

import { ConsoleLogo } from "@/components/brand"
import { Nav } from "@/components/nav"
import { Button, Notice } from "@/components/ui"
import { mfaRoute } from "@/lib/mfa"
import { portal } from "@/lib/portal"

// Live, per-user data on every page: never prerender.
export const dynamic = "force-dynamic"

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  // The portal decides who is a platform admin; the console never trusts its own guess.
  const me = await portal<{ email: string | null }>("/me")
  // Two-step sign-in is required for every platform admin (the portal enforces it on every call).
  if (!me.ok && (me.code === "mfa_required" || me.code === "mfa_setup_required")) redirect(mfaRoute(me))
  if (!me.ok && me.status === 401) redirect("/login")
  if (!me.ok) {
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <div className="grid max-w-md gap-4">
          <Notice tone="error">
            {me.code === "not_platform_admin" ? "This account is not a ByPass platform admin." : me.error}
          </Notice>
          <form action="/auth/signout" method="post">
            <Button variant="outline" type="submit">Sign out</Button>
          </form>
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr] print:block">
      <aside className="flex flex-col gap-6 bg-navy px-4 py-5 print:hidden lg:sticky lg:top-0 lg:h-dvh">
        <ConsoleLogo onDark />
        <Nav />
        <div className="mt-auto grid gap-2 border-t border-white/10 pt-4">
          <p className="truncate text-xs text-white/60" title={me.data.email ?? undefined}>{me.data.email}</p>
          <form action="/auth/signout" method="post">
            <button type="submit" className="text-sm font-medium text-white/80 hover:text-white">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="mx-auto w-full min-w-0 max-w-6xl p-4 md:p-8 print:max-w-none print:p-0">{children}</main>
    </div>
  )
}
