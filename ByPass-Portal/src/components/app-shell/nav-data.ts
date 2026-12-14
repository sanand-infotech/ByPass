import type { LucideIcon } from "lucide-react"

import { atLeast, featureForPath, type AccessMap, type FeatureId } from "@/lib/auth/access"
import {
  Ban,
  Banknote,
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardList,
  // Code2, // API Reference link hidden
  // Database, // Run Database Query link hidden
  Headset,
  History,
  BadgeCheck,
  BookOpen,
  BellRing,
  IdCard,
  LifeBuoy,
  Landmark,
  LayoutDashboard,
  MapPinned,
  ReceiptText,
  Route,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  Timer,
  Truck,
  Upload,
  Users,
  UsersRound,
  Wallet,
  WalletCards,
  Wrench,
} from "lucide-react"

export type NavItem = {
  title: string
  href: string
  icon: LucideIcon
  /** Only shown to the organization owner (`org.admin === uuid`), e.g. Team & Access. */
  orgAdminOnly?: boolean
  /**
   * Features that make this item visible (any one at View only or better). Defaults to the feature its
   * path belongs to; items outside every feature (Home, Settings, the guide) are always shown.
   */
  features?: FeatureId[]
  /** Opens in a new tab, for pages outside the console such as the public guide. */
  newTab?: boolean
}

export type NavGroup = {
  title: string
  icon: LucideIcon
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Dispatch",
    icon: LayoutDashboard,
    items: [
      { title: "Home", href: "/home", icon: LayoutDashboard },
      { title: "Schedule", href: "/schedule", icon: CalendarDays },
      { title: "Trips", href: "/trips", icon: ClipboardList },
      { title: "Map Overview", href: "/map-overview", icon: MapPinned },
      { title: "Track Record", href: "/track-record", icon: Route },
      { title: "Declined Trips", href: "/declined-trips", icon: Ban },
      { title: "Trips History", href: "/past-trips", icon: History },
    ],
  },
  {
    title: "People",
    icon: Users,
    items: [
      { title: "Passengers", href: "/passengers", icon: Users },
      { title: "Drivers", href: "/drivers", icon: IdCard },
      { title: "Vehicles", href: "/vehicles", icon: Truck },
      { title: "Driver Verification", href: "/driver-verification", icon: BadgeCheck },
      { title: "Support Tickets", href: "/support-tickets", icon: LifeBuoy },
    ],
  },
  {
    title: "Finance",
    icon: WalletCards,
    items: [
      { title: "Payment Reports", href: "/payment-reports", icon: ReceiptText },
      { title: "Payment Run", href: "/payment-run", icon: Banknote },
      { title: "Driver Earnings", href: "/driver-earnings", icon: Wallet },
      { title: "Payment Profiles", href: "/payment-profiles", icon: Landmark, features: ["pay", "billing"] },
      {
        title: "Payment Settings",
        href: "/payment-settings",
        icon: SlidersHorizontal,
        orgAdminOnly: true,
      },
    ],
  },
  {
    title: "Reports",
    icon: BarChart3,
    items: [
      { title: "Revenue & Profit", href: "/revenue", icon: TrendingUp },
      { title: "Reports Analysis", href: "/reports", icon: BarChart3 },
    ],
  },
  {
    title: "Admin",
    icon: Wrench,
    items: [
      {
        title: "Team & Access",
        href: "/team",
        icon: UsersRound,
        orgAdminOnly: true,
      },
      // Hidden for now (page returns 404): see src/app/(app)/database-query/page.tsx.
      // {
      //   title: "Run Database Query",
      //   href: "/database-query",
      //   icon: Database,
      //   orgAdminOnly: true,
      // },
      { title: "Contractor Sources", href: "/contractor-sources", icon: Building2 },
      { title: "Import Trips", href: "/import", icon: Upload },
      { title: "Dispatch Rules", href: "/dispatch-rules", icon: Timer },
      { title: "Passenger Notifications", href: "/notifications", icon: BellRing },
      { title: "Settings", href: "/settings", icon: Settings },
      // Hidden for now (page returns 404): see src/app/(app)/api-docs/page.tsx.
      // { title: "API Reference", href: "/api-docs", icon: Code2 },
    ],
  },
  {
    title: "Help",
    icon: BookOpen,
    items: [
      { title: "Ask ByPass", href: "/bypass-help", icon: Headset },
      { title: "ByPass Guide", href: "/guide", icon: BookOpen, newTab: true },
    ],
  },
]

/** Whether one nav item is shown to this user. */
export function navItemVisible(item: NavItem, isOrgAdmin: boolean, access: AccessMap): boolean {
  if (item.orgAdminOnly && !isOrgAdmin) return false
  if (isOrgAdmin) return true
  const features = item.features ?? (featureForPath(item.href) ? [featureForPath(item.href)!] : [])
  return features.length === 0 || features.some((f) => atLeast(access[f], "view"))
}

/** The menu for this user: hidden items and empty groups removed. */
export function visibleNavGroups(isOrgAdmin: boolean, access: AccessMap): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => navItemVisible(item, isOrgAdmin, access)),
  })).filter((group) => group.items.length > 0)
}
