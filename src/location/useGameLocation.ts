import { useEffect, useState } from 'react'
import { ensureBackground, ensureForeground, startTracking, stopTracking } from '@/location/service'
import type { BackgroundPermission, Fix, ForegroundPermission } from '@/location/types'

export function useGameLocation(code: string | null, enabled: boolean) {
  const [fix, setFix] = useState<Fix | null>(null)
  const [foreground, setForeground] = useState<ForegroundPermission>('unknown')
  const [background, setBackground] = useState<BackgroundPermission>('unknown')

  useEffect(() => {
    if (!code || !enabled) return
    let stop = () => {}
    let cancelled = false
    ;(async () => {
      const permission = await ensureForeground()
      if (cancelled) return
      setForeground(permission)
      if (permission !== 'granted') {
        setBackground('denied')
        return
      }
      const backgroundPermission = await ensureBackground()
      if (cancelled) return
      setBackground(backgroundPermission)
      stop = await startTracking(code, (next) => {
        if (!cancelled) setFix(next)
      })
    })().catch(() => {
      if (!cancelled) setForeground('denied')
    })
    return () => {
      cancelled = true
      stop()
      void stopTracking()
    }
  }, [code, enabled])

  return { fix, foreground, background }
}
