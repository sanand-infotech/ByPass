import { cn } from "@/lib/cn"

/** The ByPass mark (same drawing as the portal and the apps): a route that bypasses a blocked point. */
export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("shrink-0", className)} aria-hidden>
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

/** Mark + "ByPass" + the console label, for the sidebar and sign-in page. */
export function ConsoleLogo({ onDark = false }: { onDark?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark className="size-9" />
      <span className="flex flex-col leading-none">
        <span className={cn("text-lg font-bold tracking-tight", onDark ? "text-white" : "text-ink")}>
          By<span className={onDark ? "text-[#8FA7FF]" : "text-primary"}>Pass</span>
        </span>
        <span className={cn("mt-1 text-[10px] font-semibold tracking-[0.18em] uppercase", onDark ? "text-amber" : "text-muted")}>
          Root console
        </span>
      </span>
    </span>
  )
}

/** Mark + "ByPass by Sanand", for documents such as invoices. */
export function ByPassLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark className="size-10" />
      <span className="flex flex-col leading-none">
        <span className="text-xl font-bold tracking-tight text-ink">
          By<span className="text-primary">Pass</span>
        </span>
        <span className="mt-1 text-[11px] font-semibold text-muted">by Sanand</span>
      </span>
    </span>
  )
}
