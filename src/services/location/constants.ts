import type { RetryPolicy, TrackingPolicy } from "./types";

/** Stable TaskManager name. Do not rename after a build has shipped. */
export const BACKGROUND_LOCATION_TASK = "HUNT_BACKGROUND_LOCATION_V1";

export const MODULE_VERSION = "1";

export const STORAGE_KEYS = {
  session: "hunt.location.session.v1",
  lease: "hunt.location.lease.v1",
  endpoint: "hunt.location.endpoint.v1",
  queue: "hunt.location.queue.v1",
  cursor: "hunt.location.cursor.v1",
  runtime: "hunt.location.runtime.v1",
  alertLog: "hunt.location.alert-log.v1",
} as const;

export const GAMEPLAY_CHANNEL_ID = "hunt-gameplay";

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 400,
  maxDelayMs: 2000,
  budgetMs: 10_000,
  requestTimeoutMs: 4_000,
};

/**
 * Tuned for a live outdoor game of about 30 players.
 * Stationary players must still report. Uploads are filtered in process
 * so the GPS chip can stay on without posting every OS callback.
 */
export const DEFAULT_TRACKING_POLICY: TrackingPolicy = {
  maxAccuracyMeters: 75,
  rejectMissingAccuracy: true,
  rejectMocked: true,
  rejectNullIsland: true,
  maxSampleAgeMs: 45_000,
  futureSkewMs: 5_000,
  movingDistanceMeters: 10,
  movingTimeIntervalMs: 8_000,
  movingSpeedMps: 0.8,
  stationaryHeartbeatMs: 25_000,
  retry: DEFAULT_RETRY_POLICY,
  queueLimit: 24,
  alertCooldownMs: 120_000,
  renewWithinMs: 60_000,
  tokenRefreshSkewMs: 30_000,
  requirePrecise: true,
  secureValueMaxBytes: 2048,
};

export const FOREGROUND_SERVICE_COPY = {
  notificationTitle: "HUNT location is on",
  notificationBody:
    "Sharing your position with the game until you leave or the match ends.",
  notificationColor: "#1B1B1B",
} as const;

/** Expo Location.Accuracy / ActivityType numeric values. */
export const EXPO_ACCURACY = {
  lowest: 1,
  low: 2,
  balanced: 3,
  high: 4,
  highest: 5,
  bestForNavigation: 6,
} as const;

export const EXPO_ACTIVITY = {
  other: 1,
  automotiveNavigation: 2,
  fitness: 3,
  otherNavigation: 4,
  airborne: 5,
} as const;
