"use client"

import { useEffect, useRef, useState } from "react"
import * as maplibregl from "maplibre-gl"
import { LocateFixed, Minus, Plus } from "lucide-react"
import { useTheme } from "next-themes"

import { Button } from "@/components/ui/button"
import type { LatLon } from "@/lib/ola-maps/types"
import { isValidCoordinate } from "@/lib/ola-maps/polyline"
import { cn } from "@/lib/utils"

export type OlaMapMarker = {
  id: string | number
  lat: number
  lon: number
  html: string
  width?: number
  height?: number
  popupHtml?: string
  onClick?: () => void
}

export type OlaMapPolyline = {
  id: string
  points: LatLon[]
  color?: string
  width?: number
  opacity?: number
  dashed?: boolean
}

export type OlaMapCircle = {
  id: string
  lat: number
  lon: number
  color: string
  radius?: number
  strokeColor?: string
  strokeWidth?: number
}

const WORKER_PATH = "/maplibre/maplibre-gl-worker.js"
let workerConfigured = false
function ensureMapLibreWorker() {
  if (workerConfigured || typeof window === "undefined") return
  maplibregl.setWorkerUrl(`${window.location.origin}${WORKER_PATH}`)
  workerConfigured = true
}

function getInlineEmergencyStyle(isDark: boolean): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": isDark ? "#131620" : "#eef2f6",
        },
      },
    ],
  }
}

async function fetchServerStyle(
  isDark: boolean,
  signal: AbortSignal
): Promise<{
  style: maplibregl.StyleSpecification
  notice: string | null
}> {
  const theme = isDark ? "dark" : "light"
  try {
    const res = await fetch(`${window.location.origin}/api/maps/style?theme=${theme}`, {
      signal,
    })
    if (!res.ok) {
      return {
        style: getInlineEmergencyStyle(isDark),
        notice: "Map style unavailable",
      }
    }
    const style = (await res.json()) as maplibregl.StyleSpecification
    const notice = res.headers.get("X-Map-Notice")
    return { style, notice }
  } catch {
    return {
      style: getInlineEmergencyStyle(isDark),
      notice: null,
    }
  }
}

export function OlaMap({
  markers = [],
  polylines = [],
  circles = [],
  fitPoints = [],
  fitKey,
  openPopupId,
  panTo,
  onMapClick,
  initialCenter = { lat: 39.5, lon: -98.35 },
  initialZoom = 4,
  className,
}: {
  markers?: OlaMapMarker[]
  polylines?: OlaMapPolyline[]
  circles?: OlaMapCircle[]
  fitPoints?: LatLon[]
  fitKey?: string | number
  /** Opens this marker's popup (and closes the others); null closes them all. */
  openPopupId?: string | number | null
  panTo?: LatLon | null
  onMapClick?: (point: LatLon) => void
  initialCenter?: LatLon
  initialZoom?: number
  className?: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markerInstancesRef = useRef<maplibregl.Marker[]>([])
  const markerIdsRef = useRef<Array<string | number>>([])
  const addedLayerIdsRef = useRef<string[]>([])
  const addedSourceIdsRef = useRef<string[]>([])
  const onMapClickRef = useRef(onMapClick)
  const validFitPoints = fitPoints.filter(isValidCoordinate)
  const fitPointsRef = useRef(validFitPoints)
  const appliedThemeRef = useRef<boolean | null>(null)

  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme !== "light"
  const [styleVersion, setStyleVersion] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    onMapClickRef.current = onMapClick
  }, [onMapClick])

  useEffect(() => {
    fitPointsRef.current = fitPoints.filter(isValidCoordinate)
  }, [fitPoints])

  function fitCamera(pts: LatLon[]) {
    const map = mapRef.current
    if (!map || pts.length === 0) return
    if (pts.length === 1) {
      map.easeTo({ center: [pts[0].lon, pts[0].lat], zoom: 14, duration: 400 })
      return
    }
    const bounds = new maplibregl.LngLatBounds()
    for (const p of pts) {
      bounds.extend([p.lon, p.lat])
    }
    map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 450 })
  }

  useEffect(() => {
    if (!containerRef.current) return
    ensureMapLibreWorker()

    const controller = new AbortController()
    let activeMap: maplibregl.Map | null = null
    let disposed = false

    void fetchServerStyle(isDark, controller.signal).then(({ style, notice: msg }) => {
      if (disposed || !containerRef.current) return
      setNotice(msg)
      appliedThemeRef.current = isDark

      const map = new maplibregl.Map({
        container: containerRef.current,
        style,
        center: [initialCenter.lon, initialCenter.lat],
        zoom: initialZoom,
        attributionControl: false,
      })

      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left")

      map.on("load", () => {
        setStyleVersion((v) => v + 1)
        if (fitPointsRef.current.length > 0) {
          fitCamera(fitPointsRef.current)
        }
      })

      map.on("style.load", () => {
        setStyleVersion((v) => v + 1)
      })

      map.on("click", (e) => {
        onMapClickRef.current?.({ lat: e.lngLat.lat, lon: e.lngLat.lng })
      })

      activeMap = map
      mapRef.current = map
    })

    return () => {
      disposed = true
      controller.abort()
      for (const m of markerInstancesRef.current) m.remove()
      markerInstancesRef.current = []
      if (activeMap) {
        activeMap.remove()
      }
      mapRef.current = null
      appliedThemeRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Switch basemap style cleanly only when theme actually changes after initial mount.
  useEffect(() => {
    const map = mapRef.current
    if (!map || appliedThemeRef.current === null || appliedThemeRef.current === isDark) {
      return
    }

    const controller = new AbortController()
    void fetchServerStyle(isDark, controller.signal).then(({ style, notice: msg }) => {
      if (controller.signal.aborted || mapRef.current !== map) return
      appliedThemeRef.current = isDark
      setNotice(msg)
      map.setStyle(style)
    })

    return () => controller.abort()
  }, [isDark])

  // Sync HTML Markers.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    for (const m of markerInstancesRef.current) m.remove()
    markerInstancesRef.current = []
    markerIdsRef.current = []

    for (const item of markers) {
      if (!isValidCoordinate({ lat: item.lat, lon: item.lon })) continue
      const el = document.createElement("div")
      el.innerHTML = item.html
      if (item.onClick) {
        el.style.cursor = "pointer"
        el.addEventListener("click", (e) => {
          e.stopPropagation()
          item.onClick?.()
        })
      }

      const marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([
        item.lon,
        item.lat,
      ])

      if (item.popupHtml) {
        marker.setPopup(
          new maplibregl.Popup({ offset: 14, closeButton: false }).setHTML(item.popupHtml)
        )
      }

      marker.addTo(map)
      markerInstancesRef.current.push(marker)
      markerIdsRef.current.push(item.id)
    }
  }, [markers, styleVersion])

  // Open the requested marker's popup once markers are in place.
  useEffect(() => {
    const map = mapRef.current
    if (!map || openPopupId === undefined) return
    markerInstancesRef.current.forEach((m, i) => {
      const popup = m.getPopup()
      if (!popup) return
      const want = openPopupId != null && markerIdsRef.current[i] === openPopupId
      if (want && !popup.isOpen()) m.togglePopup()
      else if (!want && popup.isOpen()) popup.remove()
    })
  }, [openPopupId, markers, styleVersion])

  // Sync Polylines & Circles as GeoJSON layers.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return

    for (const layerId of addedLayerIdsRef.current) {
      if (map.getLayer(layerId)) map.removeLayer(layerId)
    }
    for (const sourceId of addedSourceIdsRef.current) {
      if (map.getSource(sourceId)) map.removeSource(sourceId)
    }
    addedLayerIdsRef.current = []
    addedSourceIdsRef.current = []

    for (const line of polylines) {
      const valid = line.points.filter(isValidCoordinate)
      if (valid.length < 2) continue
      const sourceId = `ola-line-src-${line.id}`
      const layerId = `ola-line-lyr-${line.id}`

      map.addSource(sourceId, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: valid.map((p) => [p.lon, p.lat]),
          },
        },
      })

      map.addLayer({
        id: layerId,
        type: "line",
        source: sourceId,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": line.color ?? "#16a34a",
          "line-width": line.width ?? 4,
          "line-opacity": line.opacity ?? 0.9,
          ...(line.dashed ? { "line-dasharray": [2, 2] } : {}),
        },
      })

      addedSourceIdsRef.current.push(sourceId)
      addedLayerIdsRef.current.push(layerId)
    }

    for (const c of circles) {
      if (!isValidCoordinate({ lat: c.lat, lon: c.lon })) continue
      const sourceId = `ola-circle-src-${c.id}`
      const layerId = `ola-circle-lyr-${c.id}`

      map.addSource(sourceId, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Point",
            coordinates: [c.lon, c.lat],
          },
        },
      })

      map.addLayer({
        id: layerId,
        type: "circle",
        source: sourceId,
        paint: {
          "circle-radius": c.radius ?? 6,
          "circle-color": c.color,
          "circle-stroke-color": c.strokeColor ?? "#ffffff",
          "circle-stroke-width": c.strokeWidth ?? 2,
        },
      })

      addedSourceIdsRef.current.push(sourceId)
      addedLayerIdsRef.current.push(layerId)
    }
  }, [polylines, circles, styleVersion])

  // Refit camera when fitKey or style changes cleanly.
  useEffect(() => {
    if (fitPointsRef.current.length > 0) {
      fitCamera(fitPointsRef.current)
    }
  }, [fitKey, styleVersion])

  useEffect(() => {
    const map = mapRef.current
    if (map && panTo && isValidCoordinate(panTo)) {
      map.panTo([panTo.lon, panTo.lat], { duration: 350 })
    }
  }, [panTo])

  return (
    <div className={cn("relative h-full w-full overflow-hidden", className)}>
      <div ref={containerRef} className="h-full w-full" />

      {notice ? (
        <div className="bg-background/85 text-muted-foreground pointer-events-none absolute top-3 left-3 z-10 rounded-full border px-3 py-1 text-[11px] font-medium shadow-sm backdrop-blur-md">
          {notice}
        </div>
      ) : null}

      <div className="absolute right-3 bottom-3 z-10 flex flex-col gap-1.5">
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={() => mapRef.current?.zoomIn()}
          aria-label="Zoom in"
          className="bg-card/90 border shadow-sm backdrop-blur"
        >
          <Plus className="size-4" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={() => mapRef.current?.zoomOut()}
          aria-label="Zoom out"
          className="bg-card/90 border shadow-sm backdrop-blur"
        >
          <Minus className="size-4" />
        </Button>
        {validFitPoints.length > 0 ? (
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            onClick={() => fitCamera(validFitPoints)}
            aria-label="Fit map to markers"
            className="bg-card/90 border shadow-sm backdrop-blur"
          >
            <LocateFixed className="size-4" />
          </Button>
        ) : null}
      </div>
    </div>
  )
}
