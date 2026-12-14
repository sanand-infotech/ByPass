"use client"

import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts"

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { formatMoney, type CurrencyCode } from "@/lib/metrics/units"
import type { Bucket } from "@/lib/reports/profit"

/**
 * Revenue and driver pay per period as paired bars, profit as a line, all on one money axis. Colours are
 * the app's validated categorical order (chart-1, -2, -3), assigned in that fixed order.
 */
export function RevenueChart({
  buckets,
  currency,
  includesPay,
}: {
  buckets: Bucket[]
  currency: CurrencyCode
  includesPay: boolean
}) {
  const config = {
    revenue: { label: "Revenue", color: "var(--chart-1)" },
    ...(includesPay
      ? {
          driverPay: { label: "Driver pay", color: "var(--chart-2)" },
          profit: { label: "Profit", color: "var(--chart-3)" },
        }
      : {}),
  } satisfies ChartConfig

  const compact = (v: number) =>
    new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, style: "currency", currency }).format(v)

  return (
    <ChartContainer config={config} className="aspect-auto h-[280px] w-full">
      <ComposedChart data={buckets} margin={{ left: 4, right: 8, top: 8 }} barGap={2} barCategoryGap="22%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
        <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => compact(v)} />
        <ChartTooltip
          cursor={{ fillOpacity: 0.06 }}
          content={
            <ChartTooltipContent
              indicator="dot"
              formatter={(value, name, item) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
                    <span className="text-muted-foreground">{config[name as keyof typeof config]?.label ?? name}</span>
                  </span>
                  <span className="text-foreground font-mono font-medium tabular-nums">{formatMoney(Number(value), currency)}</span>
                </div>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} itemSorter={null} />
        <Bar dataKey="revenue" fill="var(--color-revenue)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        {includesPay ? <Bar dataKey="driverPay" fill="var(--color-driverPay)" radius={[4, 4, 0, 0]} maxBarSize={36} /> : null}
        {includesPay ? (
          <Line
            dataKey="profit"
            type="monotone"
            stroke="var(--color-profit)"
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, stroke: "var(--card)", fill: "var(--color-profit)" }}
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
          />
        ) : null}
      </ComposedChart>
    </ChartContainer>
  )
}
