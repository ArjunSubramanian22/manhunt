import assert from "node:assert/strict";
import { test } from "node:test";
import { validateSample } from "../../src/services/location/accuracy";
import { buildNativeTaskOptions, decideTransmit } from "../../src/services/location/battery";
import { DEFAULT_TRACKING_POLICY, EXPO_ACCURACY, EXPO_ACTIVITY } from "../../src/services/location/constants";
import { normalizeFix } from "../../src/services/location/geo";
import { fix } from "./helpers.ts";

const now = 1_700_000_000_000;

test("native tracking keeps delivering while a player stands still", () => {
  const options = buildNativeTaskOptions();
  assert.equal(options.accuracy, EXPO_ACCURACY.high);
  assert.equal(options.activityType, EXPO_ACTIVITY.otherNavigation);
  assert.equal(options.distanceInterval, 0);
  assert.equal(options.pausesUpdatesAutomatically, false);
  assert.equal(options.showsBackgroundLocationIndicator, true);
  assert.equal(options.timeInterval, 4_000);
  assert.equal(options.deferredUpdatesInterval, 5_000);
  assert.equal(options.foregroundService.killServiceOnDestroy, false);
  assert.equal(options.foregroundService.notificationTitle.length > 0, true);
  assert.equal(options.foregroundService.notificationBody.includes("screen") || options.foregroundService.notificationBody.includes("game"), true);
});

test("uploads the first fix, holds a stationary repeat, then sends a heartbeat", () => {
  const policy = DEFAULT_TRACKING_POLICY;
  const sample = validateSample(normalizeFix(fix({ timestamp: now }), "gps"), now, policy);
  assert.equal(sample.accepted, true);
  assert.equal(decideTransmit(sample, null, policy, now).reason, "first-fix");
  const cursor = {
    latitude: sample.latitude,
    longitude: sample.longitude,
    recordedAtMs: now,
    submittedAtMs: now,
  };
  assert.equal(decideTransmit(sample, cursor, policy, now + 1_000).transmit, false);
  const heartbeat = decideTransmit(sample, cursor, policy, now + policy.stationaryHeartbeatMs);
  assert.equal(heartbeat.transmit, true);
  assert.equal(heartbeat.heartbeat, true);
});

test("uploads again after the player moves", () => {
  const policy = DEFAULT_TRACKING_POLICY;
  const sample = validateSample(normalizeFix(fix({ timestamp: now }), "gps"), now, policy);
  const cursor = {
    latitude: sample.latitude,
    longitude: sample.longitude,
    recordedAtMs: now,
    submittedAtMs: now,
  };
  const moved = validateSample(
    normalizeFix(fix({ timestamp: now + 1_000, longitude: sample.longitude + 0.001 }), "gps"),
    now + 1_000,
    policy,
  );
  assert.equal(decideTransmit(moved, cursor, policy, now + 1_000).reason, "moved");
});
