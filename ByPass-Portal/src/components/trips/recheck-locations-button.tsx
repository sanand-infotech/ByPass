"use client"

import { useTransition } from "react"
import { Loader2, MapPinned } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { recheckTripLocationsAction } from "@/lib/actions/trip-locations"
import { guardAction } from "@/lib/client/guard-action"
import { useAppRouter } from "@/hooks/use-app-router"

/** Re-pins this period's trips whose map point is missing or in the wrong country. */
export function RecheckLocationsButton({ from, to }: { from: string; to: string }) {
  const [pending, startTransition] = useTransition()
  const router = useAppRouter()

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await guardAction(recheckTripLocationsAction(from, to))
              if (!result.ok) {
                toast.error(result.error)
                return
              }
              toast.success(result.message)
              if (result.fixed > 0) router.refresh()
            })
          }
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <MapPinned className="size-4" />}
          Fix map pins
        </Button>
      </TooltipTrigger>
      <TooltipContent>Re-locate trips in this period whose map pin is missing or in the wrong country</TooltipContent>
    </Tooltip>
  )
}
