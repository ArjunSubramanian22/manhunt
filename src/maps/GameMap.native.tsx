import { useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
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
        focusToken: props.focusToken ?? 0,
        showArena: props.showArena !== false,
      }),
    [props.center, props.radiusM, props.jail, props.me, props.teammates, props.reveals, props.focusToken, props.showArena],
  )

  useEffect(() => {
    ref.current?.postMessage(command)
  }, [command])

  function onMessage(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        type?: string
        latitude?: number
        longitude?: number
        message?: string
      }
      if (message.type === 'pick' && message.latitude != null && message.longitude != null) {
        props.onPick?.({ latitude: message.latitude, longitude: message.longitude })
      }
      if (message.type === 'error' && typeof message.message === 'string') setMapError(message.message)
    } catch {
      // Ignore malformed map messages.
    }
  }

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
      {mapError ? <Text style={styles.error}>{mapError}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.bg },
  web: { flex: 1, backgroundColor: '#E8EEF2' },
  error: { position: 'absolute', left: 12, right: 12, bottom: 12, color: colors.text, backgroundColor: colors.surface, padding: 8 },
})
