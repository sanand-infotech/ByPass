import { MapPin, MapPinOff, MapPinX } from "lucide-react"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export function LocationStatusIcon({
  verified,
  hasCoordinates,
}: {
  verified: boolean
  hasCoordinates: boolean
}) {
  if (!hasCoordinates) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <MapPinX className="text-destructive size-4.5" />
        </TooltipTrigger>
        <TooltipContent>Location unavailable</TooltipContent>
      </Tooltip>
    )
  }

  if (verified) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <MapPin className="size-4.5 text-success" />
        </TooltipTrigger>
        <TooltipContent>Location verified by passenger</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <MapPinOff className="size-4.5 text-warning" />
      </TooltipTrigger>
      <TooltipContent>Location to be verified by passenger</TooltipContent>
    </Tooltip>
  )
}
