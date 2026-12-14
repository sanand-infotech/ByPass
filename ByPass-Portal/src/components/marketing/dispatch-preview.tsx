import {
  CalendarDays,
  CheckCircle2,
  LayoutDashboard,
  Navigation,
  Plus,
  Route,
  Truck,
  Users,
  Wallet,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

/*
 * A drawn (not screenshotted) preview of the dispatch console for the public
 * site. It is built from the same tokens and badge variants as the real app
 * so it stays crisp, follows the theme and never goes stale like an image.
 * The rows are illustrative sample content, not customer data.
 */

const STATS = [
  { label: "Trips", value: "42", tone: "text-foreground" },
  { label: "No driver", value: "3", tone: "text-warning" },
  { label: "Late", value: "1", tone: "text-destructive" },
  { label: "Done", value: "28", tone: "text-success" },
] as const

const ROWS = [
  { time: "08:30", who: "Pat M.", to: "Mercy Clinic", driver: "Riley D.", status: "In progress", variant: "info" },
  { time: "09:15", who: "Jo R.", to: "Lakeside Dialysis", driver: null, status: "Pending", variant: "warning" },
  { time: "10:00", who: "Sam K.", to: "Northside Rehab", driver: "Dana N.", status: "Completed", variant: "success" },
  { time: "10:45", who: "Alex T.", to: "City Hospital", driver: "Riley D.", status: "Completed", variant: "success" },
] as const

const NAV = [LayoutDashboard, Route, CalendarDays, Users, Truck, Wallet]

export function DispatchPreview({ className }: { className?: string }) {
  return (
    <div className={cn("relative", className)} aria-hidden="true">
      {/* Console window */}
      <div className="bg-card text-card-foreground relative overflow-hidden rounded-2xl shadow-[0_30px_80px_-20px_oklch(0.1_0.05_292/60%)] ring-1 ring-white/10">
        <div className="bg-surface-sunken flex items-center gap-2 border-b px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-[oklch(0.7_0.17_25)]" />
          <span className="size-2.5 rounded-full bg-[oklch(0.82_0.15_85)]" />
          <span className="size-2.5 rounded-full bg-[oklch(0.75_0.15_150)]" />
          <span className="bg-background text-muted-foreground ml-3 flex-1 truncate rounded-md border px-3 py-1 text-[11px]">
            Dispatch · Trips · Today
          </span>
        </div>

        <div className="flex">
          <div className="bg-sidebar hidden w-12 shrink-0 flex-col items-center gap-3 py-4 sm:flex">
            {NAV.map((Icon, i) => (
              <span
                key={i}
                className={cn(
                  "flex size-7 items-center justify-center rounded-lg",
                  i === 1 ? "bg-sidebar-accent text-sidebar-primary" : "text-sidebar-muted"
                )}
              >
                <Icon className="size-3.5" />
              </span>
            ))}
          </div>

          <div className="min-w-0 flex-1 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-heading text-sm font-bold">Trips</p>
                <p className="text-muted-foreground text-[11px]">Thursday · 42 scheduled</p>
              </div>
              <span className="bg-primary text-primary-foreground inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold">
                <Plus className="size-3" />
                New trip
              </span>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-2">
              {STATS.map((s) => (
                <div key={s.label} className="bg-surface-sunken/70 rounded-lg border px-2.5 py-2">
                  <p className="text-muted-foreground truncate text-[10px] font-medium">{s.label}</p>
                  <p className={cn("font-heading text-base font-bold tabular-nums", s.tone)}>{s.value}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 divide-y rounded-lg border">
              {ROWS.map((r) => (
                <div key={r.time} className="flex items-center gap-3 px-3 py-2.5 text-[11px]">
                  <span className="text-muted-foreground w-9 shrink-0 font-mono tabular-nums">{r.time}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.who}</span>
                    <span className="text-muted-foreground block truncate">→ {r.to}</span>
                  </span>
                  <span className="hidden w-20 shrink-0 truncate sm:block">
                    {r.driver ?? <span className="text-primary font-semibold">Assign driver</span>}
                  </span>
                  <Badge variant={r.variant} className="shrink-0 px-1.5 py-0 text-[10px]">
                    {r.status}
                  </Badge>
                </div>
              ))}
            </div>
            <p className="text-muted-foreground mt-3 text-right text-[11px] sm:pb-14">
              4 of 42 trips · <span className="text-primary font-semibold">View all</span>
            </p>
          </div>
        </div>
      </div>

      {/* Floating: notification toast */}
      <div className="animate-float bg-card text-card-foreground absolute -top-5 right-4 hidden items-center gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-xl sm:flex lg:-right-6">
        <span className="bg-success/15 text-success flex size-7 items-center justify-center rounded-full">
          <CheckCircle2 className="size-4" />
        </span>
        <span className="text-[11px] leading-tight">
          <span className="block font-semibold">Driver assigned and notified</span>
          <span className="text-muted-foreground">Jo R. · 09:15 pickup</span>
        </span>
      </div>

      {/* Floating: live route card */}
      <div
        className="animate-float bg-card text-card-foreground absolute -bottom-12 left-6 hidden w-60 overflow-hidden rounded-xl border shadow-xl sm:block lg:-left-8"
        style={{ animationDelay: "-3s" }}
      >
        <svg viewBox="0 0 224 96" className="bg-surface-sunken block h-24 w-full">
          <g className="stroke-border" strokeWidth="6" fill="none" strokeLinecap="round">
            <path d="M-10 70 H240" />
            <path d="M60 -10 V110" />
            <path d="M150 -10 V110" />
            <path d="M-10 26 H240" />
          </g>
          <path
            d="M24 70 H60 V26 H150 V58"
            fill="none"
            className="stroke-primary animate-route"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="70" r="5" className="fill-primary" />
          <circle cx="150" cy="58" r="9" className="fill-sidebar-primary/30" />
          <circle cx="150" cy="58" r="5" className="fill-sidebar-primary" />
        </svg>
        <div className="flex items-center gap-2 px-3 py-2.5 text-[11px]">
          <span className="relative flex size-2">
            <span className="bg-success absolute inline-flex size-full animate-ping rounded-full opacity-60" />
            <span className="bg-success relative inline-flex size-2 rounded-full" />
          </span>
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold">Riley D.</span>
            <span className="text-muted-foreground"> · Van 12 · 6 min to pickup</span>
          </span>
          <Navigation className="text-primary size-3.5 shrink-0" />
        </div>
      </div>
    </div>
  )
}
