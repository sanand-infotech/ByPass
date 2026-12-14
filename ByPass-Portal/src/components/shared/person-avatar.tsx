import { cn } from "@/lib/utils"

export function initialsOf(name: string | null | undefined, fallback = "?") {
  const source = name?.trim() || fallback
  const parts = source.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return source.slice(0, 2).toUpperCase()
}

// A small set of calm tints; the same name always gets the same one.
const TINTS = [
  "bg-chart-1/15 text-chart-1",
  "bg-chart-2/15 text-chart-2",
  "bg-chart-3/15 text-chart-3",
  "bg-chart-4/15 text-chart-4",
  "bg-chart-5/18 text-chart-5",
]

function tintFor(seed: string) {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return TINTS[h % TINTS.length]
}

/** Initials avatar with a stable colour per person, plus an optional status dot. */
export function PersonAvatar({
  name,
  size = "md",
  status,
  className,
}: {
  name: string | null | undefined
  size?: "sm" | "md" | "lg"
  status?: "online" | "away" | "offline"
  className?: string
}) {
  const dims = size === "sm" ? "size-7 text-[10px]" : size === "lg" ? "size-14 text-lg" : "size-9 text-xs"
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <span
        className={cn(
          "font-heading flex items-center justify-center rounded-full font-bold",
          dims,
          tintFor(name ?? "?")
        )}
        aria-hidden
      >
        {initialsOf(name)}
      </span>
      {status ? (
        <span
          className={cn(
            "ring-card absolute right-0 bottom-0 size-2.5 rounded-full ring-2",
            status === "online" ? "bg-success" : status === "away" ? "bg-warning" : "bg-muted-foreground/50"
          )}
          aria-hidden
        />
      ) : null}
    </span>
  )
}
