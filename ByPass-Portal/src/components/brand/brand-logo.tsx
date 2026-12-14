import { cn } from "@/lib/utils"

/**
 * The ByPass mark: a route that arcs around a blocked point on the straight road and carries on.
 * Inline SVG, so it is crisp at any size and needs no image request.
 */
export function BrandMark({ className = "size-8", title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={cn("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width="48" height="48" rx="12" fill="#2347E8" />
      <g transform="translate(0 -3)">
        <path d="M7 32 H41" stroke="#fff" strokeOpacity="0.4" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="0.5 5.5" />
        <circle cx="24" cy="32" r="3.4" fill="#FBBF24" />
        <path d="M7 32 C14 32 14.5 18.5 24 18.5 C33.5 18.5 34 32 40.5 32" stroke="#fff" strokeWidth="3.8" fill="none" strokeLinecap="round" />
        <path d="M36.4 27.9 L40.5 32 L36.4 36.1" stroke="#fff" strokeWidth="3.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

/** Kept for existing callers: the square mark on its own. */
export function BrandIcon({ className = "size-8" }: { className?: string; priority?: boolean }) {
  return <BrandMark className={className} title="ByPass" />
}

/**
 * Mark + "ByPass" wordmark, optionally with "by Sanand" beneath. Text, not an image, so it follows the
 * theme: `onDark` forces light text for dark surfaces such as the sidebar.
 */
export function BrandLogo({
  className,
  onDark = false,
  tagline = false,
  size = "md",
}: {
  className?: string
  /** Light text for dark backgrounds (sidebar, footer, auth panel). */
  onDark?: boolean
  /** Show "by Sanand" under the name. */
  tagline?: boolean
  size?: "sm" | "md" | "lg"
  /** Accepted for compatibility; the logo has no image to preload. */
  priority?: boolean
}) {
  const mark = size === "lg" ? "size-11" : size === "sm" ? "size-7" : "size-9"
  const word = size === "lg" ? "text-[1.75rem]" : size === "sm" ? "text-lg" : "text-[1.4rem]"
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)} aria-label={tagline ? "ByPass by Sanand" : "ByPass"} role="img">
      <BrandMark className={mark} />
      <span className="flex flex-col leading-none" aria-hidden>
        <span className={cn("font-extrabold tracking-tight", word, onDark ? "text-white" : "text-foreground")}>
          By<span className={onDark ? "text-[#8FA8FF]" : "text-primary"}>Pass</span>
        </span>
        {tagline ? (
          <span
            className={cn(
              "mt-1 text-[0.6rem] font-semibold tracking-[0.22em] uppercase",
              onDark ? "text-white/60" : "text-muted-foreground"
            )}
          >
            by Sanand
          </span>
        ) : null}
      </span>
    </span>
  )
}

/**
 * Logo for printed and PDF documents (bills, driver logs, reports): always the light-paper version,
 * whatever the screen theme, with "by Sanand" so the issuer is clear on paper.
 */
export function PaperLogo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)} role="img" aria-label="ByPass by Sanand">
      <BrandMark className="size-8" />
      <span className="flex flex-col leading-none" aria-hidden>
        <span className="text-xl font-extrabold tracking-tight text-[#111827]">
          By<span className="text-[#2347E8]">Pass</span>
        </span>
        <span className="mt-0.5 text-[0.55rem] font-semibold tracking-[0.22em] text-[#6B7280] uppercase">by Sanand</span>
      </span>
    </span>
  )
}
