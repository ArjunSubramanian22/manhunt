export type MapPoint = { latitude: number; longitude: number }

export type MapMarker = MapPoint & {
  id: string
  label: string
  color: string
}

export type MapReveal = MapPoint & {
  id: string
  label: string
  radiusM: number
  stale: boolean
}

export type GameMapProps = {
  center: MapPoint
  radiusM: number
  jail?: MapPoint | null
  me?: (MapPoint & { accuracy?: number; color: string }) | null
  teammates?: MapMarker[]
  reveals?: MapReveal[]
  pickMode?: 'center' | 'jail' | null
  onPick?: (point: MapPoint) => void
  pickups?: { id: string; latitude: number; longitude: number; radiusM: number; label: string; color: string }[]
  focusToken?: number
  /** When false, streets stay visible and no boundary or jail is drawn yet. */
  showArena?: boolean
  /** Clears space above the map controls or under the status bar. */
  chromeInsetTop?: number
  /** Lifts attribution above a dock or tool bar. */
  chromeInsetBottom?: number
  /** Compass and zoom sit above the dock, or under the status bar on setup. */
  controlAnchor?: 'top' | 'bottom'
  onRecenter?: () => void
}
