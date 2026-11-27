import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { circlePolygon } from '@/lib/geo'
import { mapStyleUrl } from '@/env'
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
  on: (event: string, handler: (event: { lngLat: LngLat }) => void) => void
  addSource: (id: string, source: object) => void
  addLayer: (layer: object) => void
  addControl: (control: object, position?: string) => void
  getSource: (id: string) => { setData: (data: unknown) => void } | undefined
  easeTo: (options: object) => void
  remove: () => void
}

type GeoJson = { type: 'FeatureCollection'; features: unknown[] }

type LabelItem = { id: string; latitude: number; longitude: number; label: string }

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
      properties: { color: item.color ?? '#1A73E8' },
      geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] },
    })),
  }
}

function empty(): GeoJson {
  return { type: 'FeatureCollection', features: [] }
}

export function GameMap(props: GameMapProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapHandle | null>(null)
  const markers = useRef(new Map<string, MarkerHandle>())
  const maplibre = useRef<{ Marker: new (options: { element: HTMLElement; anchor?: string }) => MarkerHandle } | null>(null)
  const focus = useRef(0)
  const propsRef = useRef(props)
  const [mapError, setMapError] = useState<string | null>(null)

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
        element.style.cssText =
          'background:#fff;color:#202124;border:1px solid #dadce0;border-radius:4px;padding:2px 6px;font:600 12px/1.3 -apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.28);white-space:nowrap'
        marker = new Marker({ element, anchor: 'bottom' }).setLngLat([item.longitude, item.latitude]).addTo(map)
        markers.current.set(item.id, marker)
      }
      marker.getElement().textContent = item.label
      marker.setLngLat([item.longitude, item.latitude])
    }
  }

  function paint() {
    const map = mapRef.current
    const current = propsRef.current
    if (!map?.getSource('boundary')) return
    const arena = current.showArena !== false
    map.getSource('boundary')?.setData(arena ? boundary(current.center.latitude, current.center.longitude, current.radiusM) : empty())
    map.getSource('reveals')?.setData({
      type: 'FeatureCollection',
      features: (current.reveals ?? []).map((item) => ({
        type: 'Feature',
        properties: { label: item.label },
        geometry: { type: 'Polygon', coordinates: [circlePolygon(item.latitude, item.longitude, item.radiusM)] },
      })),
    })
    map.getSource('accuracy')?.setData(
      arena && current.me?.accuracy && current.me.accuracy > 0
        ? { type: 'FeatureCollection', features: [boundary(current.me.latitude, current.me.longitude, current.me.accuracy)] }
        : empty(),
    )
    map.getSource('jail')?.setData(arena && current.jail ? points([{ ...current.jail, color: '#F9AB00' }]) : points([]))
    map.getSource('mates')?.setData(points(current.teammates ?? []))
    map.getSource('me')?.setData(current.me ? points([current.me]) : points([]))
    const labels: LabelItem[] = []
    if (arena && current.jail) labels.push({ ...current.jail, id: 'jail', label: 'Jail' })
    if (current.me) labels.push({ id: 'me', latitude: current.me.latitude, longitude: current.me.longitude, label: 'You' })
    for (const mate of current.teammates ?? []) labels.push({ latitude: mate.latitude, longitude: mate.longitude, label: mate.label, id: `mate:${mate.id}` })
    for (const reveal of current.reveals ?? []) labels.push({ latitude: reveal.latitude, longitude: reveal.longitude, label: reveal.label, id: `reveal:${reveal.id}` })
    syncLabels(labels)
    if (current.focusToken && current.focusToken !== focus.current) {
      focus.current = current.focusToken
      const target = current.me ?? current.center
      map.easeTo({ center: [target.longitude, target.latitude], zoom: arena ? (current.me ? 17 : 15) : 2 })
    }
  }

  useEffect(() => {
    propsRef.current = props
    paint()
  })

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
    void import('maplibre-gl').then((mod) => {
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
      })
      map = created as unknown as MapHandle
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
      map.on('load', () => {
        const live = map
        if (!live) return
        const here = propsRef.current
        const show = here.showArena !== false
        live.addSource('boundary', {
          type: 'geojson',
          data: show ? boundary(here.center.latitude, here.center.longitude, here.radiusM) : empty(),
        })
        live.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#FF6534', 'fill-opacity': 0.12 } })
        live.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#E85D04', 'line-width': 3 } })
        live.addSource('reveals', { type: 'geojson', data: empty() })
        live.addLayer({ id: 'reveals-fill', type: 'fill', source: 'reveals', paint: { 'fill-color': '#D93025', 'fill-opacity': 0.16 } })
        live.addLayer({ id: 'reveals-line', type: 'line', source: 'reveals', paint: { 'line-color': '#D93025', 'line-width': 2 } })
        live.addSource('accuracy', { type: 'geojson', data: empty() })
        live.addLayer({ id: 'accuracy-fill', type: 'fill', source: 'accuracy', paint: { 'fill-color': '#1A73E8', 'fill-opacity': 0.16 } })
        live.addLayer({ id: 'accuracy-line', type: 'line', source: 'accuracy', paint: { 'line-color': '#1A73E8', 'line-width': 1.5 } })
        live.addSource('jail', { type: 'geojson', data: empty() })
        live.addLayer({ id: 'jail', type: 'circle', source: 'jail', paint: { 'circle-radius': 8, 'circle-color': '#F9AB00', 'circle-stroke-width': 2, 'circle-stroke-color': '#202124' } })
        live.addSource('mates', { type: 'geojson', data: empty() })
        live.addLayer({ id: 'mates', type: 'circle', source: 'mates', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } })
        live.addSource('me', { type: 'geojson', data: empty() })
        live.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } })
        mapRef.current = live
        paint()
      })
      map.on('click', (event: { lngLat: LngLat }) => {
        propsRef.current.onPick?.({ latitude: event.lngLat.lat, longitude: event.lngLat.lng })
      })
      created.on('error', () => {
        if (!cancelled) setMapError('Map tiles failed to load. You can still use your GPS fix.')
      })
    }).catch(() => {
      if (!cancelled) setMapError('The map library did not load.')
    })
    return () => {
      cancelled = true
      for (const marker of markers.current.values()) marker.remove()
      markers.current.clear()
      map?.remove()
      mapRef.current = null
    }
  }, [])

  return (
    <View style={styles.frame}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {mapError ? <Text style={styles.error}>{mapError}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: '#E8EEF2', overflow: 'hidden' },
  error: { position: 'absolute', left: 12, right: 12, bottom: 12, color: colors.text, backgroundColor: colors.surface, padding: 8 },
})
