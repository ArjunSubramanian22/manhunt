import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { MapChrome } from '@/components/MapChrome'
import { circlePolygon } from '@/lib/geo'
import { mapStyleUrl } from '@/env'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { colors } from '@/theme'
import type { GameMapProps } from './types'

type LngLat = { lat: number; lng: number }

type MarkerHandle = {
  setLngLat: (coordinates: [number, number]) => MarkerHandle
  getElement: () => HTMLElement
  addTo: (target: object) => MarkerHandle
  remove: () => void
}

type MapHandle = {
  on: (event: string, handler: (event: { lngLat?: LngLat }) => void) => void
  addSource: (id: string, source: object) => void
  addLayer: (layer: object) => void
  addControl: (control: object, position?: string) => void
  getSource: (id: string) => { setData: (data: unknown) => void } | undefined
  easeTo: (options: object) => void
  zoomIn: (options?: object) => void
  zoomOut: (options?: object) => void
  getBearing: () => number
  remove: () => void
}

type GeoJson = { type: 'FeatureCollection'; features: unknown[] }

type LabelItem = { id: string; latitude: number; longitude: number; label: string; tone: string }

function boundary(latitude: number, longitude: number, radiusM: number) {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [circlePolygon(latitude, longitude, radiusM)] },
  }
}

function points(items: { latitude: number; longitude: number; color?: string }[]): GeoJson {
  return {
    type: 'FeatureCollection',
    features: items.map((item) => ({
      type: 'Feature',
      properties: { color: item.color ?? colors.mapYou },
      geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] },
    })),
  }
}

function empty(): GeoJson {
  return { type: 'FeatureCollection', features: [] }
}

function labelStyle(tone: string) {
  const base =
    'pointer-events:none;border-radius:2px;padding:2px 6px;font:600 11px/1.3 IBMPlexSans,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;max-width:160px;overflow:hidden;text-overflow:ellipsis;box-shadow:0 1px 2px rgba(0,0,0,.28);'
  if (tone === 'jail') return `${base}background:#FFC400;color:#090B0E;border:1px solid #202124;`
  if (tone === 'stale') return `${base}background:#fff;color:#5C6770;border:1px dashed #27D9E7;`
  if (tone === 'reveal') return `${base}background:#fff;color:#0E4C54;border:1px solid #27D9E7;`
  if (tone === 'you') return `${base}background:#fff;color:#174EA6;border:1px solid #1A73E8;`
  return `${base}background:#fff;color:#202124;border:1px solid #DADCE0;`
}

export function GameMap(props: GameMapProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapHandle | null>(null)
  const markers = useRef(new Map<string, MarkerHandle>())
  const maplibre = useRef<{ Marker: new (options: { element: HTMLElement; anchor?: string }) => MarkerHandle } | null>(null)
  const focus = useRef(0)
  const propsRef = useRef(props)
  const paintRef = useRef<() => void>(() => undefined)
  const [mapError, setMapError] = useState<string | null>(null)
  const [bearing, setBearing] = useState(0)
  const reduced = usePrefersReducedMotion()
  const duration = reduced ? 0 : 180

  function syncLabels(items: LabelItem[]) {
    const map = mapRef.current
    const Marker = maplibre.current?.Marker
    if (!map || !Marker) return
    const next = new Set(items.map((item) => item.id))
    for (const [id, marker] of markers.current) {
      if (!next.has(id)) {
        marker.remove()
        markers.current.delete(id)
      }
    }
    for (const item of items) {
      let marker = markers.current.get(item.id)
      if (!marker) {
        const element = document.createElement('div')
        element.style.cssText = labelStyle(item.tone)
        marker = new Marker({ element, anchor: 'bottom' }).setLngLat([item.longitude, item.latitude]).addTo(map)
        markers.current.set(item.id, marker)
      }
      const element = marker.getElement()
      element.style.cssText = labelStyle(item.tone)
      element.textContent = item.label
      marker.setLngLat([item.longitude, item.latitude])
    }
  }

  function paint() {
    const map = mapRef.current
    const current = propsRef.current
    if (!map?.getSource('boundary')) return
    const arena = current.showArena !== false
    map.getSource('boundary')?.setData(arena ? boundary(current.center.latitude, current.center.longitude, current.radiusM) : empty())
    map.getSource('pickups')?.setData({
      type: 'FeatureCollection',
      features: (current.pickups ?? []).map((item) => ({
        type: 'Feature',
        properties: { color: item.color },
        geometry: { type: 'Polygon', coordinates: [circlePolygon(item.latitude, item.longitude, item.radiusM)] },
      })),
    })
    map.getSource('pickup-points')?.setData(
      points((current.pickups ?? []).map((item) => ({ latitude: item.latitude, longitude: item.longitude, color: item.color }))),
    )
    map.getSource('reveals')?.setData({
      type: 'FeatureCollection',
      features: (current.reveals ?? []).map((item) => ({
        type: 'Feature',
        properties: { stale: item.stale },
        geometry: { type: 'Polygon', coordinates: [circlePolygon(item.latitude, item.longitude, item.radiusM)] },
      })),
    })
    map.getSource('accuracy')?.setData(
      arena && current.me?.accuracy && current.me.accuracy > 0
        ? { type: 'FeatureCollection', features: [boundary(current.me.latitude, current.me.longitude, current.me.accuracy)] }
        : empty(),
    )
    map.getSource('jail')?.setData(arena && current.jail ? points([{ ...current.jail, color: colors.mapJail }]) : points([]))
    map.getSource('mates')?.setData(points(current.teammates ?? []))
    map.getSource('me')?.setData(current.me ? points([{ ...current.me, color: colors.mapYou }]) : points([]))
    const labels: LabelItem[] = []
    if (arena && current.jail) labels.push({ ...current.jail, id: 'jail', label: 'Jail', tone: 'jail' })
    if (current.me) labels.push({ id: 'me', latitude: current.me.latitude, longitude: current.me.longitude, label: 'You', tone: 'you' })
    for (const mate of current.teammates ?? []) {
      labels.push({ latitude: mate.latitude, longitude: mate.longitude, label: mate.label, id: `mate:${mate.id}`, tone: 'team' })
    }
    for (const pickup of current.pickups ?? []) {
      labels.push({
        latitude: pickup.latitude,
        longitude: pickup.longitude,
        label: pickup.label,
        id: `pickup:${pickup.id}`,
        tone: 'reveal',
      })
    }
    for (const reveal of current.reveals ?? []) {
      labels.push({
        latitude: reveal.latitude,
        longitude: reveal.longitude,
        label: reveal.label,
        id: `reveal:${reveal.id}`,
        tone: reveal.stale ? 'stale' : 'reveal',
      })
    }
    syncLabels(labels)
    if (host.current) host.current.style.cursor = current.onPick ? 'crosshair' : ''
    if (current.focusToken && current.focusToken !== focus.current) {
      focus.current = current.focusToken
      const target = current.me ?? current.center
      map.easeTo({ center: [target.longitude, target.latitude], zoom: arena ? (current.me ? 17 : 15) : 2, duration: reduced ? 0 : 450 })
    }
  }

  useEffect(() => {
    propsRef.current = props
    paintRef.current = paint
    paint()
  })

  useEffect(() => {
    const id = 'hunt-map-chrome-style'
    let style = document.getElementById(id) as HTMLStyleElement | null
    if (!style) {
      style = document.createElement('style')
      style.id = id
      document.head.appendChild(style)
    }
    const bottom = props.chromeInsetBottom ?? 12
    style.textContent = `.maplibregl-ctrl-bottom-left{margin-bottom:${bottom}px !important;}`
  }, [props.chromeInsetBottom])

  useEffect(() => {
    const node = host.current
    if (!node) return
    let map: MapHandle | null = null
    let cancelled = false
    const linkId = 'hunt-maplibre-css'
    if (!document.getElementById(linkId)) {
      const link = document.createElement('link')
      link.id = linkId
      link.rel = 'stylesheet'
      link.href = 'https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.css'
      document.head.appendChild(link)
    }
    void import('maplibre-gl')
      .then((mod) => {
        if (cancelled) return
        const maplibregl = mod.default
        maplibre.current = maplibregl as unknown as NonNullable<(typeof maplibre)['current']>
        const arena = propsRef.current.showArena !== false
        const created = new maplibregl.Map({
          container: node,
          style: mapStyleUrl,
          center: [propsRef.current.center.longitude, propsRef.current.center.latitude],
          zoom: arena ? 16 : 2,
          attributionControl: false,
          pitchWithRotate: false,
          dragRotate: true,
          touchPitch: false,
        })
        map = created as unknown as MapHandle
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
        map.on('rotate', () => setBearing(map?.getBearing() ?? 0))
        map.on('load', () => {
          const live = map
          if (!live) return
          const here = propsRef.current
          const show = here.showArena !== false
          live.addSource('boundary', {
            type: 'geojson',
            data: show ? boundary(here.center.latitude, here.center.longitude, here.radiusM) : empty(),
          })
          live.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': colors.mapBoundary, 'fill-opacity': 0.1 } })
          live.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': colors.mapBoundary, 'line-width': 3 } })
          live.addSource('pickups', { type: 'geojson', data: empty() })
          live.addLayer({
            id: 'pickups-fill',
            type: 'fill',
            source: 'pickups',
            paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 },
          })
          live.addLayer({
            id: 'pickups-line',
            type: 'line',
            source: 'pickups',
            paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [1.2, 1] },
          })
          live.addSource('pickup-points', { type: 'geojson', data: empty() })
          live.addLayer({
            id: 'pickup-points',
            type: 'circle',
            source: 'pickup-points',
            paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' },
          })
          live.addSource('reveals', { type: 'geojson', data: empty() })
          live.addLayer({
            id: 'reveals-fill',
            type: 'fill',
            source: 'reveals',
            paint: { 'fill-color': colors.mapReveal, 'fill-opacity': ['case', ['==', ['get', 'stale'], true], 0.08, 0.16] },
          })
          live.addLayer({
            id: 'reveals-line',
            type: 'line',
            source: 'reveals',
            filter: ['!=', ['get', 'stale'], true],
            paint: { 'line-color': colors.mapReveal, 'line-width': 2 },
          })
          live.addLayer({
            id: 'reveals-line-stale',
            type: 'line',
            source: 'reveals',
            filter: ['==', ['get', 'stale'], true],
            paint: { 'line-color': colors.mapReveal, 'line-width': 2, 'line-dasharray': [1.4, 1.2] },
          })
          live.addSource('accuracy', { type: 'geojson', data: empty() })
          live.addLayer({ id: 'accuracy-fill', type: 'fill', source: 'accuracy', paint: { 'fill-color': colors.mapYou, 'fill-opacity': 0.14 } })
          live.addLayer({ id: 'accuracy-line', type: 'line', source: 'accuracy', paint: { 'line-color': colors.mapYou, 'line-width': 1.5 } })
          live.addSource('jail', { type: 'geojson', data: empty() })
          live.addLayer({
            id: 'jail',
            type: 'circle',
            source: 'jail',
            paint: { 'circle-radius': 8, 'circle-color': colors.mapJail, 'circle-stroke-width': 2, 'circle-stroke-color': colors.mapInk },
          })
          live.addSource('mates', { type: 'geojson', data: empty() })
          live.addLayer({
            id: 'mates',
            type: 'circle',
            source: 'mates',
            paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' },
          })
          live.addSource('me', { type: 'geojson', data: empty() })
          live.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 12, 'circle-color': '#ffffff' } })
          live.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': colors.mapYou } })
          mapRef.current = live
          paintRef.current()
        })
        map.on('click', (event) => {
          if (!event.lngLat) return
          propsRef.current.onPick?.({ latitude: event.lngLat.lat, longitude: event.lngLat.lng })
        })
        created.on('error', () => {
          if (!cancelled) setMapError('Map tiles failed to load. You can still use your GPS fix.')
        })
      })
      .catch(() => {
        if (!cancelled) setMapError('The map library did not load.')
      })
    const markerMap = markers.current
    return () => {
      cancelled = true
      for (const marker of markerMap.values()) marker.remove()
      markerMap.clear()
      map?.remove()
      mapRef.current = null
    }
  }, [])

  const anchor = props.controlAnchor ?? 'top'
  const inset = anchor === 'bottom' ? (props.chromeInsetBottom ?? 12) + 8 : (props.chromeInsetTop ?? 12)

  return (
    <View style={styles.frame}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      <MapChrome
        anchor={anchor}
        inset={inset}
        bearing={bearing}
        onZoomIn={() => mapRef.current?.zoomIn({ duration })}
        onZoomOut={() => mapRef.current?.zoomOut({ duration })}
        onNorth={() => mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration })}
        onRecenter={props.onRecenter}
      />
      {mapError ? <Text style={styles.error}>{mapError}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.mapPaper, overflow: 'hidden' },
  error: {
    position: 'absolute',
    left: 12,
    right: 72,
    bottom: 12,
    color: colors.text,
    backgroundColor: colors.surface,
    padding: 8,
    zIndex: 3,
  },
})
