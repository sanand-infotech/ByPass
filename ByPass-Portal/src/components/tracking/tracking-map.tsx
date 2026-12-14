"use client"

import dynamic from "next/dynamic"

import { Skeleton } from "@/components/ui/skeleton"

// MapLibre touches `window` at module init, so it never runs during SSR.
const OlaMap = dynamic(() => import("@/components/maps/ola-map").then((m) => m.OlaMap), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
})

const CAR = `<div style="width:30px;height:30px;border-radius:9999px;background:#7c3aed;border:3px solid white;box-shadow:0 2px 6px rgba(0,0,0,.45)"></div>`

/** The driver's last known position on a small map. */
export function TrackingMap({ lat, lon }: { lat: number; lon: number }) {
  return <OlaMap markers={[{ id: "driver", lat, lon, html: CAR, width: 30, height: 30 }]} initialCenter={{ lat, lon }} initialZoom={14} panTo={{ lat, lon }} />
}
