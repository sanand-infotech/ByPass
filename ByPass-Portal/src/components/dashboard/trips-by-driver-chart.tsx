"use client"

import { useAppRouter } from "@/hooks/use-app-router"

import { startNavigationProgress } from "@/components/app-shell/navigation-progress"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import type { TripsByDriverPoint } from "@/lib/data/dashboard"

const chartConfig = {
  count: {
    label: "Trips",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

const MAX_LABEL = 15

/** A driver name on the axis: click (or Enter) opens the driver's profile. */
function DriverTick({
  x,
  y,
  payload,
  idByName,
  open,
}: {
  x?: number
  y?: number
  payload?: { value: string }
  idByName: Map<string, number>
  open: (id: number) => void
}) {
  const name = payload?.value ?? ""
  const id = idByName.get(name)
  const label = name.length > MAX_LABEL ? `${name.slice(0, MAX_LABEL - 1)}…` : name
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={-4}
        y={0}
        dy={4}
        textAnchor="end"
        fontSize={12}
        className="fill-foreground cursor-pointer hover:underline focus:underline focus:outline-none"
        role="link"
        tabIndex={0}
        aria-label={`Open ${name}'s profile`}
        onClick={() => id != null && open(id)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && id != null && open(id)}
      >
        <title>{name}</title>
        {label}
      </text>
    </g>
  )
}

export function TripsByDriverChart({ data }: { data: TripsByDriverPoint[] }) {
  const router = useAppRouter()
  const height = Math.max(160, data.length * 32)
  const idByName = new Map(data.map((d) => [d.driverName, d.driverId]))
  const open = (id: number) => {
    startNavigationProgress()
    router.push(`/drivers/${id}`)
  }

  return (
    <ChartContainer config={chartConfig} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid horizontal={false} />
        <XAxis type="number" dataKey="count" hide allowDecimals={false} />
        <YAxis
          type="category"
          dataKey="driverName"
          tickLine={false}
          axisLine={false}
          width={110}
          tick={<DriverTick idByName={idByName} open={open} />}
        />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
        <Bar
          dataKey="count"
          fill="var(--color-count)"
          radius={4}
          barSize={16}
          className="cursor-pointer"
          onClick={(d) => {
            const id = (d as unknown as { payload?: TripsByDriverPoint }).payload?.driverId
            if (id != null) open(id)
          }}
        />
      </BarChart>
    </ChartContainer>
  )
}
