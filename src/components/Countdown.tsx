import { useEffect, useRef, useState } from 'react'
import { Text, type TextStyle } from 'react-native'
import { formatClock, remainingMs } from '@/lib/time'
import { display } from '@/theme'

export function Countdown({
  endsAt,
  frozen,
  frozenMs,
  offsetMs,
  color,
  style,
  onElapsed,
}: {
  endsAt: string | null
  frozen: boolean
  frozenMs: number
  offsetMs: number
  color: string
  style?: TextStyle
  onElapsed?: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const fired = useRef(false)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [])
  const ms = remainingMs({ endsAt, frozen, frozenRemainingMs: frozenMs, offsetMs, clientNowMs: now })
  useEffect(() => {
    if (!frozen && endsAt && ms === 0 && !fired.current) {
      fired.current = true
      onElapsed?.()
    }
    if (ms > 1000) fired.current = false
  }, [ms, frozen, endsAt, onElapsed])
  return (
    <Text style={[display, { color, fontVariant: ['tabular-nums'], fontSize: 76, letterSpacing: -1 }, style]} maxFontSizeMultiplier={1.3}>
      {formatClock(ms)}
    </Text>
  )
}
