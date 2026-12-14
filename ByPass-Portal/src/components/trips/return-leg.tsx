import { Repeat } from "lucide-react"

import { formatAddress, formatTimeOrWillCall } from "@/lib/format/trip-display"
import type { LegAddress } from "@/lib/trips/legs"
import { cn } from "@/lib/utils"

/**
 * The second path of a round trip in a list row: from the destination back
 * home, at the return pick-up time ("Will Call" when none is set).
 */
export function ReturnLegLine({
  tripType,
  home,
  destination,
  returnTime,
  className,
}: {
  tripType: string | null
  home: LegAddress
  destination: LegAddress
  /** Omit to leave the time out; null shows "Will Call". */
  returnTime?: string | null
  className?: string
}) {
  if (tripType !== "round") return null
  const from = formatAddress(destination)
  const to = formatAddress(home)
  return (
    <span
      className={cn("text-primary flex min-w-0 items-center gap-1.5 text-xs", className)}
      title={`Return: ${from} → ${to}`}
    >
      <Repeat className="size-3 shrink-0" aria-hidden />
      <span className="truncate">
        <span className="font-semibold">Return{returnTime !== undefined ? ` ${formatTimeOrWillCall(returnTime)}` : ""}</span>
        <span className="text-muted-foreground"> · back to {to}</span>
      </span>
    </span>
  )
}
