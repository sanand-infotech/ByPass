import Link from "next/link"

import { cn } from "@/lib/utils"

const RANGES = [7, 30, 90] as const

export function RangeSwitch({ current }: { current: 7 | 30 | 90 }) {
  return (
    <div className="bg-muted/80 border-border/60 inline-flex items-center gap-0.5 rounded-full border p-0.5 text-xs font-semibold">
      {RANGES.map((r) => (
        <Link
          key={r}
          href={`/home?range=${r}`}
          replace
          scroll={false}
          className={cn(
            "rounded-full px-3 py-1 transition-all duration-150",
            r === current
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {r}d
        </Link>
      ))}
    </div>
  )
}
