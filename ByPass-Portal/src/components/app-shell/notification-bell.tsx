"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, CheckCircle2, ChevronRight, LifeBuoy, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DriverRequestsList } from "@/components/dashboard/driver-requests-list"
import { getNotificationSummary, type NotificationSummary } from "@/lib/actions/notifications"
import { cn } from "@/lib/utils"

const REFRESH_MS = 60_000
const MIN_GAP_MS = 20_000

export function NotificationBell() {
  const pathname = usePathname()
  const [summary, setSummary] = useState<NotificationSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const lastFetch = useRef(0)

  const refresh = useCallback(async (force = false) => {
    if (!force && Date.now() - lastFetch.current < MIN_GAP_MS) return
    lastFetch.current = Date.now()
    setLoading(true)
    try {
      setSummary(await getNotificationSummary())
    } catch {
      // Keep the last good summary; the bell is a convenience, not critical.
    } finally {
      setLoading(false)
    }
  }, [])

  // Refresh on navigation (throttled) and every minute while the tab is visible.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-navigate: the state update happens after the server action resolves
    void refresh()
  }, [pathname, refresh])

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true)
    }, REFRESH_MS)
    return () => window.clearInterval(id)
  }, [refresh])

  const total = summary?.total ?? 0
  const items = summary?.items ?? []

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) void refresh()
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={total > 0 ? `Notifications: ${total} items need attention` : "Notifications"}
        >
          <Bell className={cn("size-4", total > 0 && "motion-safe:animate-[wiggle_1s_ease-in-out_1]")} />
          {total > 0 ? (
            <span className="bg-destructive text-primary-foreground ring-background absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold tabular-nums ring-2">
              {total > 99 ? "99+" : total}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notifications</p>
            <p className="text-muted-foreground text-xs">
              {total === 0 ? "You're all caught up" : `${total} item${total === 1 ? "" : "s"} need attention`}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh notifications"
            onClick={() => void refresh(true)}
            disabled={loading}
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {summary?.error ? (
            <p className="text-destructive px-2 pb-2 text-xs">Some counts could not be loaded: {summary.error}</p>
          ) : null}
          {summary == null ? (
            <div className="grid gap-2 p-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="bg-muted skeleton-shimmer h-9 rounded-lg" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <CheckCircle2 className="text-success size-6" aria-hidden />
              <p className="text-sm font-medium">Nothing waiting on you</p>
              <p className="text-muted-foreground text-xs">New tickets, driver requests and trip issues will show up here.</p>
            </div>
          ) : (
            <ul className="grid gap-0.5">
              {items.map((i) => (
                <li key={i.key}>
                  <Link
                    href={i.href}
                    onClick={() => setOpen(false)}
                    className="hover:bg-muted/70 group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors"
                  >
                    <span
                      className={cn(
                        "flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs font-bold tabular-nums",
                        i.tone === "warning" ? "bg-warning/18 text-warning" : "bg-primary/12 text-primary"
                      )}
                    >
                      {i.count}
                    </span>
                    <span className="flex-1">{i.label}</span>
                    <ChevronRight className="text-muted-foreground size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {summary ? (
            <DriverRequestsList requests={summary.requests ?? []} onNavigate={() => setOpen(false)} className="[&>p]:px-2.5 [&>p]:text-[11px] [&>p]:font-semibold [&>p]:tracking-wider" />
          ) : null}

          {summary && summary.tickets.length > 0 ? (
            <div className="mt-2 border-t pt-2">
              <p className="text-muted-foreground px-2.5 pb-1 text-[11px] font-semibold tracking-wider uppercase">
                Latest support requests
              </p>
              {summary.tickets.map((t) => (
                <Link
                  key={t.id}
                  href={`/support-tickets?ticket=${t.id}`}
                  onClick={() => setOpen(false)}
                  className="hover:bg-muted/70 flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm"
                >
                  <LifeBuoy className="text-primary mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{t.subject}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      #{t.id} · {t.driverName}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
