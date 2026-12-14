import Link from "next/link"

/**
 * Passenger names open the full passenger profile page (/passengers/[id]),
 * like drivers and vehicles, instead of a side panel. `PassengerDetailsScope`
 * stays as a pass-through so the screens that wrap their lists in it need no
 * other changes.
 */
export function PassengerDetailsScope({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export function PassengerDetailsButton({
  passengerId,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "href"> & { passengerId: number }) {
  return <Link href={`/passengers/${passengerId}`} {...props} />
}
