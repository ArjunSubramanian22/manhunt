import type { GeoPoint } from "./types";

const EARTH_RADIUS_METERS = 6_371_000;
const METERS_PER_LAT_DEGREE = 110_540;
const METERS_PER_LNG_DEGREE = 111_320;

export interface PlayArea {
  center: GeoPoint;
  radiusMeters: number;
}

export interface RouteSample {
  offsetMs: number;
  point: GeoPoint;
  accuracyMeters: number;
}

export interface RouteOptions {
  seed: number;
  durationMs: number;
  tickMs: number;
  speedMps: number;
  area: PlayArea;
  accuracyMeters?: number;
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pointFromOffset(origin: GeoPoint, eastMeters: number, northMeters: number): GeoPoint {
  const lat = origin.lat + northMeters / METERS_PER_LAT_DEGREE;
  const lngScale = Math.cos(toRadians(origin.lat));
  const lng = origin.lng + eastMeters / (METERS_PER_LNG_DEGREE * (lngScale === 0 ? 1 : lngScale));
  return { lat, lng };
}

/** Seeded walk inside a circle. The same seed always yields the same samples. */
export function generateRoute(options: RouteOptions): RouteSample[] {
  if (options.tickMs <= 0 || options.durationMs <= 0) {
    throw new Error("Route duration and tick must be positive");
  }
  if (options.speedMps < 0) {
    throw new Error("Route speed cannot be negative");
  }
  const random = mulberry32(options.seed);
  const steps = Math.max(1, Math.round(options.durationMs / options.tickMs));
  const accuracy = options.accuracyMeters ?? 5;
  let current = randomPoint(options.area, random);
  let waypoint = randomPoint(options.area, random);
  const samples: RouteSample[] = [];
  for (let step = 0; step < steps; step += 1) {
    samples.push({
      offsetMs: step * options.tickMs,
      point: current,
      accuracyMeters: accuracy,
    });
    const stepMeters = options.speedMps * (options.tickMs / 1000);
    current = moveToward(current, waypoint, stepMeters, options.area.center);
    if (haversineMeters(current, waypoint) <= 1) {
      waypoint = randomPoint(options.area, random);
    }
  }
  return samples;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomPoint(area: PlayArea, random: () => number): GeoPoint {
  const angle = random() * Math.PI * 2;
  const radius = Math.sqrt(random()) * area.radiusMeters;
  return pointFromOffset(area.center, Math.cos(angle) * radius, Math.sin(angle) * radius);
}

function moveToward(from: GeoPoint, to: GeoPoint, maxMeters: number, origin: GeoPoint): GeoPoint {
  const distance = haversineMeters(from, to);
  if (distance <= maxMeters || distance === 0) {
    return { lat: to.lat, lng: to.lng };
  }
  const fraction = maxMeters / distance;
  const start = toLocal(from, origin);
  const end = toLocal(to, origin);
  return fromLocal(
    {
      x: start.x + (end.x - start.x) * fraction,
      y: start.y + (end.y - start.y) * fraction,
    },
    origin,
  );
}

function toLocal(point: GeoPoint, origin: GeoPoint): { x: number; y: number } {
  const lngScale = METERS_PER_LNG_DEGREE * Math.cos(toRadians(origin.lat));
  return {
    x: (point.lng - origin.lng) * lngScale,
    y: (point.lat - origin.lat) * METERS_PER_LAT_DEGREE,
  };
}

function fromLocal(point: { x: number; y: number }, origin: GeoPoint): GeoPoint {
  return pointFromOffset(origin, point.x, point.y);
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
