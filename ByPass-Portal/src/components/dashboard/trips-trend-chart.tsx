"use client"

import { useAppRouter } from "@/hooks/use-app-router"
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts"
import { format, parseISO } from "date-fns"

import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import type { TripsTrendPoint } from "@/lib/data/dashboard"

const chartConfig = {
  count: {
    label: "Trips",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig

export function TripsTrendChart({ points }: { points: TripsTrendPoint[] }) {
  const router = useAppRouter()
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-[220px] w-full cursor-pointer">
      <AreaChart
        data={points}
        margin={{ left: 0, right: 8 }}
        onClick={(state) => {
          // Clicking anywhere on a day opens that day's trips.
          const label = (state as { activeLabel?: unknown } | null)?.activeLabel
          if (typeof label === "string" && /^\d{4}-\d{2}-\d{2}$/.test(label)) {
            router.push(`/trips?from=${label}&to=${label}`)
          }
        }}
      >
        <defs>
          <linearGradient id="tripsTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-count)" stopOpacity={0.4} />
            <stop offset="95%" stopColor="var(--color-count)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(value: string) => format(parseISO(value), "MMM d")}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              labelFormatter={(value) => format(parseISO(value as string), "EEEE, MMM d")}
            />
          }
        />
        <Area
          dataKey="count"
          type="monotone"
          fill="url(#tripsTrendFill)"
          stroke="var(--color-count)"
          strokeWidth={2}
        />
      </AreaChart>
    </ChartContainer>
  )
}
