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
  focusToken?: number
  /** When false, streets stay visible and no boundary or jail is drawn yet. */
  showArena?: boolean
}
