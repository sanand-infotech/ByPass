"use client"

import { RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useAppRouter } from "@/hooks/use-app-router"
import { cn } from "@/lib/utils"

/** Reloads the page's data in place; the icon spins until the fresh data has rendered. */
export function RefreshButton({ label = "Refresh" }: { label?: string }) {
  const router = useAppRouter()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => router.refresh()}
          disabled={router.isPending}
          aria-label={label}
          aria-busy={router.isPending || undefined}
        >
          <RefreshCw className={cn("size-4", router.isPending && "animate-spin")} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{router.isPending ? "Refreshing…" : label}</TooltipContent>
    </Tooltip>
  )
}
