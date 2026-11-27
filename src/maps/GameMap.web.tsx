import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { circlePolygon } from '@/lib/geo'
import { mapStyleUrl } from '@/env'
import { colors } from '@/theme'
import type { GameMapProps } from './types'

type MapHandle = {
  on: (event: string, handler: (event: { lngLat: { lat: number; lng: number } }) => void) => void
  addSource: (id: string, source: object) => void
  addLayer: (layer: object) => void
  addControl: (control: object, position?: string) => void
  getSource: (id: string) => { setData: (data: unknown) => void } | undefined
  easeTo: (options: object) => void
  remove: () => void
}

type GeoJson = { type: 'FeatureCollection'; features: unknown[] }

function boundary(latitude: number, longitude: number, radiusM: number) {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [circlePolygon(latitude, longitude, radiusM)] },
  }
}

function points(items: { latitude: number; longitude: number; color?: string; label?: string }[]): GeoJson {
  return {
    type: 'FeatureCollection',
    features: items.map((item) => ({
      type: 'Feature',
      properties: { color: item.color ?? '#F5F7FA', label: item.label ?? '' },
      geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] },
    })),
  }
}

export function GameMap(props: GameMapProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapHandle | null>(null)
  const focus = useRef(0)
  const propsRef = useRef(props)

  function paint() {
    const map = mapRef.current
    const current = propsRef.current
    if (!map?.getSource('boundary')) return
    map.getSource('boundary')?.setData(boundary(current.center.latitude, current.center.longitude, current.radiusM))
    map.getSource('reveals')?.setData({
      type: 'FeatureCollection',
      features: (current.reveals ?? []).map((item) => ({
        type: 'Feature',
        properties: { label: item.label },
        geometry: { type: 'Polygon', coordinates: [circlePolygon(item.latitude, item.longitude, item.radiusM)] },
      })),
    })
    map.getSource('jail')?.setData(current.jail ? points([{ ...current.jail, color: '#FFC400', label: 'Jail' }]) : points([]))
    map.getSource('mates')?.setData(points(current.teammates ?? []))
    map.getSource('me')?.setData(current.me ? points([{ ...current.me, label: 'You' }]) : points([]))
    if (current.focusToken && current.focusToken !== focus.current) {
      focus.current = current.focusToken
      const target = current.me ?? current.center
      map.easeTo({ center: [target.longitude, target.latitude], zoom: current.me ? 17 : 15 })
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
      const created = new maplibregl.Map({
        container: node,
        style: mapStyleUrl,
        center: [propsRef.current.center.longitude, propsRef.current.center.latitude],
        zoom: 16,
        attributionControl: false,
      })
      map = created as unknown as MapHandle
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
      map.on('load', () => {
        const live = map
        if (!live) return
        live.addSource('boundary', { type: 'geojson', data: boundary(propsRef.current.center.latitude, propsRef.current.center.longitude, propsRef.current.radiusM) })
        live.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#FF6534', 'fill-opacity': 0.12 } })
        live.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#FF6534', 'line-width': 2 } })
        live.addSource('reveals', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        live.addLayer({ id: 'reveals-fill', type: 'fill', source: 'reveals', paint: { 'fill-color': '#FF365F', 'fill-opacity': 0.16 } })
        live.addLayer({ id: 'reveals-line', type: 'line', source: 'reveals', paint: { 'line-color': '#FF365F', 'line-width': 1.5 } })
        live.addSource('jail', { type: 'geojson', data: points([]) })
        live.addLayer({ id: 'jail', type: 'circle', source: 'jail', paint: { 'circle-radius': 8, 'circle-color': '#FFC400', 'circle-stroke-width': 2, 'circle-stroke-color': '#090D12' } })
        live.addSource('mates', { type: 'geojson', data: points([]) })
        live.addLayer({ id: 'mates', type: 'circle', source: 'mates', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#090D12' } })
        live.addSource('me', { type: 'geojson', data: points([]) })
        live.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': '#F5F7FA' } })
        mapRef.current = live
        paint()
      })
      map.on('click', (event: { lngLat: { lat: number; lng: number } }) => {
        propsRef.current.onPick?.({ latitude: event.lngLat.lat, longitude: event.lngLat.lng })
      })
    })
    return () => {
      cancelled = true
      map?.remove()
      mapRef.current = null
    }
  }, [])

  return (
    <View style={styles.frame}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
})
