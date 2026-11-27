import { useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { MapChrome } from '@/components/MapChrome'
import { mapStyleUrl } from '@/env'
import { colors } from '@/theme'
import { mapDocument } from './mapHtml'
import type { GameMapProps } from './types'

type MapWebProps = {
  ref?: Ref<WebView>
  originWhitelist?: string[]
  source?: { html: string }
  onMessage?: (event: WebViewMessageEvent) => void
  onLoadEnd?: () => void
  javaScriptEnabled?: boolean
  domStorageEnabled?: boolean
  style?: object
}

const MapWeb = WebView as unknown as ComponentType<MapWebProps>

export function GameMap(props: GameMapProps) {
  const ref = useRef<WebView>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [bearing, setBearing] = useState(0)
  const html = useMemo(() => mapDocument(mapStyleUrl), [])
  const command = useMemo(
    () =>
      JSON.stringify({
        center: props.center,
        radiusM: props.radiusM,
        jail: props.jail ?? null,
        me: props.me ?? null,
        teammates: props.teammates ?? [],
        reveals: props.reveals ?? [],
        pickups: props.pickups ?? [],
        focusToken: props.focusToken ?? 0,
        showArena: props.showArena !== false,
        chromeInsetBottom: props.chromeInsetBottom ?? 12,
      }),
    [props.center, props.radiusM, props.jail, props.me, props.teammates, props.reveals, props.pickups, props.focusToken, props.showArena, props.chromeInsetBottom],
  )

  useEffect(() => {
    ref.current?.postMessage(command)
  }, [command])

  function sendControl(message: { zoom?: number; north?: boolean }) {
    ref.current?.postMessage(JSON.stringify({ type: 'control', ...message }))
  }

  function onMessage(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        type?: string
        latitude?: number
        longitude?: number
        bearing?: number
        message?: string
      }
      if (message.type === 'pick' && message.latitude != null && message.longitude != null) {
        props.onPick?.({ latitude: message.latitude, longitude: message.longitude })
      }
      if (message.type === 'bearing' && typeof message.bearing === 'number') setBearing(message.bearing)
      if (message.type === 'error' && typeof message.message === 'string') setMapError(message.message)
    } catch {
      // Ignore malformed map messages.
    }
  }

  const anchor = props.controlAnchor ?? 'top'
  const inset = anchor === 'bottom' ? (props.chromeInsetBottom ?? 12) + 8 : (props.chromeInsetTop ?? 12)

  return (
    <View style={styles.frame}>
      <MapWeb
        ref={ref}
        originWhitelist={['*']}
        source={{ html }}
        onMessage={onMessage}
        onLoadEnd={() => ref.current?.postMessage(command)}
        javaScriptEnabled
        domStorageEnabled
        style={styles.web}
      />
      <MapChrome
        anchor={anchor}
        inset={inset}
        bearing={bearing}
        onZoomIn={() => sendControl({ zoom: 1 })}
        onZoomOut={() => sendControl({ zoom: -1 })}
        onNorth={() => sendControl({ north: true })}
        onRecenter={props.onRecenter}
      />
      {mapError ? <Text style={styles.error}>{mapError}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.mapPaper },
  web: { flex: 1, backgroundColor: colors.mapPaper },
  error: { position: 'absolute', left: 12, right: 72, bottom: 12, color: colors.text, backgroundColor: colors.surface, padding: 8, zIndex: 3 },
})
