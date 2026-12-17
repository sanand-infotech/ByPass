import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { Suspense } from "react"

import { NavigationProgress } from "@/components/app-shell/navigation-progress"
import { PendingContent } from "@/components/app-shell/pending-content"
import { AppSidebar } from "@/components/app-shell/app-sidebar"
import { KeyboardShortcuts } from "@/components/app-shell/keyboard-shortcuts"
import { SiteHeader } from "@/components/app-shell/site-header"
import { AccessDenied } from "@/components/auth/access-denied"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { getCurrentUserResult } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [result, cookieStore] = await Promise.all([
    getCurrentUserResult(),
    cookies(),
  ])

  if (result.status === "unauthenticated") redirect("/login")
  if (result.status === "denied" && result.reason === "must-change-password") redirect("/set-password")
  if (result.status === "denied" && result.reason === "mfa-setup") redirect("/mfa/setup")
  if (result.status === "denied" && result.reason === "mfa-challenge") redirect("/mfa")
  if (result.status === "denied") return <AccessDenied reason={result.reason} />

  const { user } = result
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false"

  return (
      <SidebarProvider defaultOpen={defaultOpen}>
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <Suspense fallback={null}>
          <KeyboardShortcuts canCreateTrips={canControlDispatch(user)} />
        </Suspense>
        <AppSidebar isOrgAdmin={user.isOrgAdmin} access={user.access} />
        <SidebarInset className="bg-background">
          <SiteHeader user={user} />
          <PendingContent>
            <div className="animate-page-enter flex min-w-0 flex-1 flex-col">
              {children}
            </div>
          </PendingContent>
        </SidebarInset>
      </SidebarProvider>
      )
}
