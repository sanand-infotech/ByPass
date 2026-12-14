import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import { ArrowLeft, Building2 } from "lucide-react"

import { cn } from "@/lib/utils"

/** Standard page wrapper: consistent padding, width and vertical rhythm. */
export function PageShell({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-5 p-4 md:gap-6 md:p-6", className)}>
      {children}
    </div>
  )
}

/**
 * Page title block used on every screen. Matches the Home greeting hero: a
 * soft tinted card with an icon tile, title, one-line description and the
 * page's primary actions. `children` renders as a toolbar row underneath
 * (tabs, filters, date pickers).
 */
export function PageHeader({
  icon: Icon,
  title,
  description,
  eyebrow,
  actions,
  children,
  className,
}: {
  icon: LucideIcon
  title: React.ReactNode
  description?: React.ReactNode
  eyebrow?: React.ReactNode
  actions?: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        "surface-elevated bg-card border-border/80 relative overflow-hidden rounded-2xl border",
        "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300",
        className
      )}
    >
      <div className="bg-page-hero pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative flex flex-col gap-4 p-4 sm:p-5 md:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5 sm:gap-4">
          <span className="bg-primary/12 text-primary ring-primary/15 flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 sm:size-11">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            {eyebrow ? (
              <div className="text-muted-foreground mb-0.5 text-[11px] font-semibold tracking-wider uppercase">
                {eyebrow}
              </div>
            ) : null}
            <h1 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{title}</h1>
            {description ? (
              <div className="text-muted-foreground mt-0.5 text-sm">{description}</div>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2 lg:justify-end">{actions}</div> : null}
      </div>
      {children ? (
        <div className="bg-surface-sunken/60 relative flex flex-wrap items-center gap-2 border-t px-4 py-2.5 sm:px-5 md:px-6">
          {children}
        </div>
      ) : null}
    </header>
  )
}

/** Shown on org-scoped pages when the signed-in account has no organization. */
export function NoOrgNotice() {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="bg-card surface-elevated max-w-sm rounded-2xl border p-6 text-center">
        <span className="bg-muted text-muted-foreground mx-auto mb-3 flex size-11 items-center justify-center rounded-xl">
          <Building2 className="size-5" aria-hidden />
        </span>
        <h1 className="text-base font-semibold">No organization yet</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Your account isn&apos;t linked to an organization, so there&apos;s nothing to show here. Ask your
          administrator to add you to one.
        </p>
      </div>
    </div>
  )
}

/**
 * Header for a single record (a driver, a vehicle): back link, a large
 * avatar or icon, the record's name with status badges, a meta line and
 * actions. Same surface as PageHeader so detail pages feel like the rest.
 */
export function ProfileHero({
  back,
  media,
  title,
  badges,
  meta,
  actions,
  children,
}: {
  back: { href: string; label: string }
  media: React.ReactNode
  title: React.ReactNode
  badges?: React.ReactNode
  meta?: React.ReactNode
  actions?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <header className="surface-elevated bg-card border-border/80 relative overflow-hidden rounded-2xl border motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">
      <div className="bg-page-hero pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative flex flex-col gap-4 p-4 sm:p-5 md:p-6">
        <Link
          href={back.href}
          className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs font-semibold tracking-wide uppercase transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> {back.label}
        </Link>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            {media}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{title}</h1>
                {badges}
              </div>
              {meta ? <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">{meta}</div> : null}
            </div>
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {children}
      </div>
    </header>
  )
}
