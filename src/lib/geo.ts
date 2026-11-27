const EARTH_M = 6_371_000

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r1 = (lat1 * Math.PI) / 180
  const r2 = (lat2 * Math.PI) / 180
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(r1) * Math.cos(r2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function destinationPoint(
  lat: number,
  lng: number,
  distanceM: number,
  bearingDeg: number,
): { lat: number; lng: number } {
  const ang = distanceM / EARTH_M
  const bearing = (bearingDeg * Math.PI) / 180
  const lat1 = (lat * Math.PI) / 180
  const lng1 = (lng * Math.PI) / 180
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(ang) + Math.cos(lat1) * Math.sin(ang) * Math.cos(bearing))
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(ang) * Math.cos(lat1),
      Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2),
    )
  let lngDeg = (lng2 * 180) / Math.PI
  lngDeg = lngDeg - Math.floor((lngDeg + 180) / 360) * 360
  return { lat: (lat2 * 180) / Math.PI, lng: lngDeg }
}

export function circlePolygon(
  lat: number,
  lng: number,
  radiusM: number,
  steps = 64,
): [number, number][] {
  const ring: [number, number][] = []
  for (let i = 0; i <= steps; i += 1) {
    const point = destinationPoint(lat, lng, radiusM, (360 * i) / steps)
    ring.push([point.lng, point.lat])
  }
  return ring
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}
