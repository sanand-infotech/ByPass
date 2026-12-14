import Link from "next/link"
import { CircleHelp } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { NotificationBell } from "@/components/app-shell/notification-bell"
import { QuickSearch } from "@/components/app-shell/quick-search"
import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { UserMenu } from "@/components/app-shell/user-menu"
import type { CurrentUser } from "@/lib/auth/current-user"

export function SiteHeader({ user }: { user: CurrentUser }) {
  return (
    <header className="bg-background/80 border-border/70 sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b px-3 backdrop-blur-md md:px-5">
      <SidebarTrigger className="text-muted-foreground hover:text-foreground -ml-1 rounded-lg" />
      <Separator orientation="vertical" className="h-4 self-center opacity-60" />

      <QuickSearch isOrgAdmin={user.isOrgAdmin} access={user.access} />

      <div className="ml-auto flex items-center gap-1.5">
        <NotificationBell />
        <Button variant="ghost" size="icon" asChild>
          <Link href="/guide" target="_blank" rel="noopener" aria-label="Help: open the Urbroute Guide" title="Urbroute Guide">
            <CircleHelp className="size-4" />
          </Link>
        </Button>
        <ThemeToggle />
        <Separator orientation="vertical" className="h-4 self-center opacity-60" />
        <UserMenu
          name={user.name}
          email={user.email}
          orgName={user.org?.name ?? null}
          isOrgAdmin={user.isOrgAdmin}
        />
      </div>
    </header>
  )
}
