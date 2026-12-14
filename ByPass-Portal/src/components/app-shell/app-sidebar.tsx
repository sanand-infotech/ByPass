"use client"

import { Fragment, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronDown, ExternalLink } from "lucide-react"

import { BrandIcon, BrandLogo } from "@/components/brand/brand-logo"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar"
import { visibleNavGroups } from "@/components/app-shell/nav-data"
import type { AccessMap } from "@/lib/auth/access"
import { cn } from "@/lib/utils"

function isItemActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

const DEFAULT_OPEN_GROUPS = new Set(["Dispatch", "People", "Reports", "Help"])

export function AppSidebar({ isOrgAdmin, access }: { isOrgAdmin: boolean; access: AccessMap }) {
  const pathname = usePathname()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const isIconCollapsed = state === "collapsed" && !isMobile

  const visibleGroups = visibleNavGroups(isOrgAdmin, access)

  const activeGroupTitle =
    visibleGroups.find((group) =>
      group.items.some((item) => isItemActive(pathname, item.href))
    )?.title ?? null

  const [prevPathname, setPrevPathname] = useState(pathname)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    for (const group of visibleGroups) {
      initial[group.title] =
        DEFAULT_OPEN_GROUPS.has(group.title) || group.title === activeGroupTitle
    }
    return initial
  })

  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    if (activeGroupTitle && !openGroups[activeGroupTitle]) {
      setOpenGroups((prev) => ({ ...prev, [activeGroupTitle]: true }))
    }
  }

  function toggleGroup(title: string) {
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }))
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-sidebar-border h-14 justify-center border-b px-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <Link
          href="/home"
          onClick={() => isMobile && setOpenMobile(false)}
          className="flex items-center overflow-hidden"
        >
          <div className="flex items-center group-data-[collapsible=icon]:hidden">
            <BrandLogo className="h-auto w-36" priority onDark />
          </div>
          <div className="hidden items-center justify-center group-data-[collapsible=icon]:flex">
            <BrandIcon className="size-8" priority />
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent>
        {visibleGroups.map((group, groupIndex) => {
          const isGroupOpen = openGroups[group.title] ?? true
          const groupHasActive = group.items.some((item) =>
            isItemActive(pathname, item.href)
          )

          return (
            <Fragment key={group.title}>
              {groupIndex > 0 ? (
                <SidebarSeparator className="mx-3 my-1 hidden group-data-[collapsible=icon]:block" />
              ) : null}

              <SidebarGroup>
                <SidebarGroupLabel asChild>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.title)}
                    aria-expanded={isGroupOpen}
                    className="text-sidebar-muted hover:text-sidebar-foreground flex w-full items-center justify-between text-[11px] font-semibold tracking-wider uppercase transition-colors"
                  >
                    <span>{group.title}</span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 transition-transform duration-200",
                        !isGroupOpen && "-rotate-90"
                      )}
                    />
                  </button>
                </SidebarGroupLabel>

                {isIconCollapsed && !isGroupOpen ? (
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <SidebarMenuButton
                            isActive={groupHasActive}
                            tooltip={`${group.title} (${group.items.length})`}
                            className={cn(
                              "rounded-lg transition-all duration-150",
                              groupHasActive &&
                                "bg-sidebar-accent text-sidebar-accent-foreground font-semibold [&_svg]:text-sidebar-primary"
                            )}
                          >
                            <group.icon />
                            <span>{group.title}</span>
                          </SidebarMenuButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="right" align="start" className="w-52">
                          <DropdownMenuLabel className="text-xs font-bold tracking-wider uppercase">
                            {group.title}
                          </DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {group.items.map((item) => {
                            const active = isItemActive(pathname, item.href)
                            return (
                              <DropdownMenuItem key={item.href} asChild>
                                <Link
                                  href={item.href}
                                  target={item.newTab ? "_blank" : undefined}
                                  rel={item.newTab ? "noopener" : undefined}
                                  className={cn(
                                    "flex items-center gap-2",
                                    active && "bg-accent font-semibold text-accent-foreground"
                                  )}
                                >
                                  <item.icon className={cn("size-4", active && "text-primary")} />
                                  <span>{item.title}</span>
                                </Link>
                              </DropdownMenuItem>
                            )
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </SidebarMenuItem>
                  </SidebarMenu>
                ) : (
                  <div
                    className={cn(
                      "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                      isGroupOpen
                        ? "grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0"
                    )}
                  >
                    <div className="overflow-hidden">
                      <SidebarGroupContent>
                        <SidebarMenu className="gap-0.5">
                          {group.items.map((item) => {
                            const active = isItemActive(pathname, item.href)
                            return (
                              <SidebarMenuItem key={item.href}>
                                <SidebarMenuButton
                                  asChild
                                  isActive={active}
                                  tooltip={
                                    isIconCollapsed
                                      ? `${group.title} · ${item.title}`
                                      : item.title
                                  }
                                  className={cn(
                                    "text-sidebar-foreground/85 hover:text-sidebar-accent-foreground relative rounded-lg transition-all duration-150",
                                    active &&
                                      "bg-sidebar-accent text-sidebar-accent-foreground font-semibold shadow-2xs [&_svg]:text-sidebar-primary before:bg-sidebar-primary before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-r-full group-data-[collapsible=icon]:before:hidden"
                                  )}
                                >
                                  <Link
                                    href={item.href}
                                    target={item.newTab ? "_blank" : undefined}
                                    rel={item.newTab ? "noopener" : undefined}
                                    onClick={() => isMobile && setOpenMobile(false)}
                                  >
                                    <item.icon />
                                    <span>{item.title}</span>
                                    {item.newTab ? (
                                      <ExternalLink className="ml-auto size-3 opacity-60" aria-label="Opens in a new tab" />
                                    ) : null}
                                  </Link>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            )
                          })}
                        </SidebarMenu>
                      </SidebarGroupContent>
                    </div>
                  </div>
                )}
              </SidebarGroup>
            </Fragment>
          )
        })}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
