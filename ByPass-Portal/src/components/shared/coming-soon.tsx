import { Construction } from "lucide-react"

/**
 * Placeholder for a screen not yet ported from the Flutter admin console.
 * Keeps every nav item navigable (no 404s) while screens are migrated one
 * at a time — see the migration plan.
 */
export function ComingSoon({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
        <div className="flex flex-1 items-center justify-center p-6 md:p-10">
          <div className="bg-card flex w-full max-w-md flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-8 text-center shadow-xs">
            <div className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-xl">
              <Construction className="size-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">{title}</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                {description ??
                  "This screen hasn't been rebuilt in the new console yet."}
              </p>
            </div>
          </div>
        </div>
        )
}
