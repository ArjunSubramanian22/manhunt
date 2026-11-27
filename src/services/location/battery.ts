import { EXPO_ACCURACY, EXPO_ACTIVITY, FOREGROUND_SERVICE_COPY } from "./constants";
import { distanceMeters } from "./geo";
import type { FixCursor, NativeLocationTaskOptions, TrackingPolicy, ValidatedSample } from "./types";

export interface TransmitDecision {
  transmit: boolean;
  heartbeat: boolean;
  reason: "first-fix" | "moved" | "moving-interval" | "heartbeat" | "held";
}

/**
 * Native distance filter stays at 0 so a player who is standing still still
 * produces fixes while the screen is locked. Radio and battery cost is cut
 * here, by deciding which of those fixes are worth uploading.
 */
export function decideTransmit(
  sample: ValidatedSample,
  cursor: FixCursor | null,
  policy: Pick<
    TrackingPolicy,
    "movingDistanceMeters" | "movingTimeIntervalMs" | "movingSpeedMps" | "stationaryHeartbeatMs"
  >,
  nowMs: number,
): TransmitDecision {
  if (!cursor) {
    return { transmit: true, heartbeat: false, reason: "first-fix" };
  }
  const moved = distanceMeters(cursor, sample);
  const elapsed = nowMs - cursor.submittedAtMs;
  if (moved >= policy.movingDistanceMeters) {
    return { transmit: true, heartbeat: false, reason: "moved" };
  }
  const moving =
    sample.speedMps != null &&
    sample.speedMps >= policy.movingSpeedMps &&
    elapsed >= policy.movingTimeIntervalMs;
  if (moving) {
    return { transmit: true, heartbeat: false, reason: "moving-interval" };
  }
  if (elapsed >= policy.stationaryHeartbeatMs) {
    return { transmit: true, heartbeat: true, reason: "heartbeat" };
  }
  return { transmit: false, heartbeat: false, reason: "held" };
}

export function buildNativeTaskOptions(): NativeLocationTaskOptions {
  return {
    accuracy: EXPO_ACCURACY.high,
    timeInterval: 10_000,
    distanceInterval: 0,
    deferredUpdatesInterval: 15_000,
    deferredUpdatesDistance: 0,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: EXPO_ACTIVITY.otherNavigation,
    mayShowUserSettingsDialog: true,
    foregroundService: {
      notificationTitle: FOREGROUND_SERVICE_COPY.notificationTitle,
      notificationBody: FOREGROUND_SERVICE_COPY.notificationBody,
      notificationColor: FOREGROUND_SERVICE_COPY.notificationColor,
      killServiceOnDestroy: false,
    },
  };
}

export function buildWebWatchOptions(): {
  enableHighAccuracy: true;
  maximumAge: number;
  timeout: number;
} {
  return {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 20_000,
  };
}

export function cursorFromUpload(sample: ValidatedSample, nowMs: number): FixCursor {
  return {
    latitude: sample.latitude,
    longitude: sample.longitude,
    recordedAtMs: sample.recordedAtMs,
    submittedAtMs: nowMs,
  };
}
