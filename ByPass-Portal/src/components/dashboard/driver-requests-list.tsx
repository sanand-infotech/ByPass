import Link from "next/link"
import { formatDistanceToNowStrict } from "date-fns"
import { FileClock, RefreshCcw } from "lucide-react"

import type { DriverRequest } from "@/lib/dashboard/summary"
import { cn } from "@/lib/utils"

function ago(at: string): string {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? "" : `${formatDistanceToNowStrict(d)} ago`
}

/**
 * The latest things drivers sent from the app (photo / document / detail
 * change requests and new uploads), each linking to its review tab. Shared by
 * the Home "Needs your attention" card and the header bell.
 */
export function DriverRequestsList({
  requests,
  onNavigate,
  className,
}: {
  requests: DriverRequest[]
  onNavigate?: () => void
  className?: string
}) {
  if (requests.length === 0) return null
  return (
    <div className={cn("mt-2 min-w-0 border-t pt-2", className)}>
      <p className="text-muted-foreground px-2 pb-1 text-xs font-medium uppercase">Requests from drivers</p>
      <ul className="grid min-w-0 gap-0.5">
        {requests.map((r) => {
          const Icon = r.isChange ? RefreshCcw : FileClock
          return (
            <li key={r.key}>
              <Link
                href={r.href}
                onClick={onNavigate}
                className="hover:bg-muted/50 flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm"
              >
                <Icon
                  className={cn("mt-0.5 size-3.5 shrink-0", r.isChange ? "text-warning" : "text-primary")}
                  aria-hidden
                />
                <span className="min-w-0">
                  <span className="block break-words">
                    <span className="font-medium">{r.driverName}</span> {r.what}
                  </span>
                  <span className="text-muted-foreground block text-xs">{ago(r.at)}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
