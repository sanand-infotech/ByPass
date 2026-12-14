import Link from "next/link"

/**
 * Driver names open the full driver profile page (/drivers/[id]) instead of a
 * side panel. `DriverDetailsScope` is kept as a pass-through so existing
 * screens (Drivers, Declined Trips, ...) need no changes.
 */
export function DriverDetailsScope({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export function DriverDetailsButton({
  driverId,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "href"> & { driverId: number }) {
  return <Link href={`/drivers/${driverId}`} {...props} />
}
