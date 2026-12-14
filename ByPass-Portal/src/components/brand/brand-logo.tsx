import Image from "next/image"

import { cn } from "@/lib/utils"

export function BrandLogo({
  className = "w-36 h-auto",
  priority = false,
  onDark = false,
}: {
  className?: string
  priority?: boolean
  /** Always use the light-on-dark artwork (e.g. on the plum sidebar). */
  onDark?: boolean
}) {
  if (onDark) {
    return (
      <Image
        src="/brand/urbroute-logo-dark.png"
        alt="Urbroute"
        width={495}
        height={152}
        priority={priority}
        className={cn("block shrink-0 object-contain", className)}
      />
    )
  }
  return (
    <>
      <Image
        src="/brand/urbroute-logo-dark.png"
        alt="Urbroute"
        width={495}
        height={152}
        priority={priority}
        className={cn("hidden shrink-0 object-contain dark:block", className)}
      />
      <Image
        src="/brand/urbroute-logo-light.png"
        alt="Urbroute"
        width={495}
        height={152}
        priority={priority}
        className={cn("block shrink-0 object-contain dark:hidden", className)}
      />
    </>
  )
}

export function BrandIcon({
  className = "size-8",
  priority = false,
}: {
  className?: string
  priority?: boolean
}) {
  return (
    <Image
      src="/brand/urbroute-icon.png"
      alt="Urbroute"
      width={200}
      height={200}
      priority={priority}
      className={cn("shrink-0 object-contain", className)}
    />
  )
}

/**
 * The Urbroute logo for printed documents (bills, report PDFs, driver logs).
 * Paper is always white, so it uses the dark-text artwork in every theme.
 */
export function PaperLogo({ className = "h-8 w-auto" }: { className?: string }) {
  return (
    <Image
      src="/brand/urbroute-logo-light.png"
      alt="Urbroute"
      width={495}
      height={152}
      priority
      className={cn("block shrink-0 object-contain object-left", className)}
    />
  )
}
