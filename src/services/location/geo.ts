import type { GeoSample, RawLocationFix, SampleSource } from "./types";

const EARTH_RADIUS_M = 6_371_000;

export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(b.latitude - a.latitude);
  const longitudeDelta = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function finiteOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

export function normalizeFix(raw: RawLocationFix, source: SampleSource): GeoSample {
  const speed = finiteOrNull(raw.coords.speed);
  const heading = finiteOrNull(raw.coords.heading);
  return {
    latitude: raw.coords.latitude,
    longitude: raw.coords.longitude,
    accuracyMeters: finiteOrNull(raw.coords.accuracy),
    altitudeMeters: finiteOrNull(raw.coords.altitude),
    altitudeAccuracyMeters: finiteOrNull(raw.coords.altitudeAccuracy),
    speedMps: speed != null && speed >= 0 ? speed : null,
    headingDegrees: heading != null && heading >= 0 && heading <= 360 ? heading : null,
    recordedAtMs: raw.timestamp,
    mocked: raw.mocked === true,
    source,
  };
}
