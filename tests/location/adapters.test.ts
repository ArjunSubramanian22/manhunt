import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createBrowserGeolocation,
  createExpoNotificationsClient,
  createFetchTransport,
} from "../../src/services/location/adapters";
import { assertHttpsEndpoint } from "../../src/services/location/endpoints";
import { LocationError } from "../../src/services/location/errors";
import { createGameplayAlert, shouldSendAlert, systemAlert } from "../../src/services/location/alerts";
import { GAMEPLAY_CHANNEL_ID } from "../../src/services/location/constants";
import { buildSubmitBody } from "../../src/services/location/submit";
import { lease, session } from "./helpers.ts";

test("fetch transport sends the bearer token and idempotency key over HTTPS options", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const transport = createFetchTransport(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response('{"error":"lease_expired"}', { status: 403 });
  });
  const result = await transport.submit({
    url: "https://game.example/location",
    submissionId: "sub-1",
    accessToken: "access-token",
    tokenType: "Bearer",
    timeoutMs: 1_000,
    extraHeaders: { Authorization: "Bearer nope", apikey: "anon-key" },
    body: buildSubmitBody({
      submissionId: "sub-1",
      sample: {
        latitude: 30,
        longitude: -97,
        accuracyMeters: 6,
        altitudeMeters: null,
        altitudeAccuracyMeters: null,
        speedMps: 1,
        headingDegrees: 10,
        recordedAtMs: 2_000,
        mocked: false,
        source: "gps",
        ageMs: 0,
        accepted: true,
      },
      heartbeat: false,
      lease: lease(1_000),
      session: session(),
      platform: "ios",
      nowMs: 2_000,
    }),
  });
  assert.equal(result.leaseExpired, true);
  assert.equal(result.retryable, false);
  const headers = new Headers(calls[0]?.init.headers);
  assert.equal(headers.get("authorization"), "Bearer access-token");
  assert.equal(headers.get("apikey"), "anon-key");
  assert.equal(headers.get("idempotency-key"), "sub-1");
  assert.equal(calls[0]?.init.redirect, "error");
});

test("network failures are retryable and do not throw", async () => {
  const transport = createFetchTransport(async () => {
    throw new Error("offline");
  });
  const result = await transport.submit({
    url: "https://game.example/location",
    submissionId: "sub-1",
    accessToken: "access-token",
    tokenType: "Bearer",
    timeoutMs: 50,
    body: buildSubmitBody({
      submissionId: "sub-1",
      sample: {
        latitude: 30,
        longitude: -97,
        accuracyMeters: 6,
        altitudeMeters: null,
        altitudeAccuracyMeters: null,
        speedMps: null,
        headingDegrees: null,
        recordedAtMs: 1,
        mocked: false,
        source: "gps",
        ageMs: 0,
        accepted: true,
      },
      heartbeat: true,
      lease: lease(1),
      session: session(),
      platform: "android",
      nowMs: 1,
    }),
  });
  assert.equal(result.status, 0);
  assert.equal(result.retryable, true);
});

test("plaintext and tokenized endpoints are rejected", () => {
  assert.doesNotThrow(() => assertHttpsEndpoint("https://game.example/location", "submitUrl"));
  assert.doesNotThrow(() => assertHttpsEndpoint("http://127.0.0.1:54321/location", "submitUrl"));
  assert.throws(() => assertHttpsEndpoint("http://game.example/location", "submitUrl"), LocationError);
  assert.throws(
    () => assertHttpsEndpoint("https://game.example/location?access_token=secret", "submitUrl"),
    LocationError,
  );
});

test("gameplay alerts have stable copy and a cooldown", () => {
  const alert = systemAlert("location-stale");
  assert.equal(alert.kind, "location-stale");
  assert.equal(alert.title.length > 0, true);
  assert.equal(shouldSendAlert({}, "location-stale", 1_000, 120_000), true);
  assert.equal(shouldSendAlert({ "location-stale": 1_000 }, "location-stale", 50_000, 120_000), false);
  assert.equal(shouldSendAlert({ "location-stale": 1_000 }, "location-stale", 130_000, 120_000), true);
  assert.throws(() => createGameplayAlert({ kind: "game-started", title: " ", body: "Go", severity: "info" }));
  const game = createGameplayAlert({
    kind: "proximity-warning",
    title: "Player nearby",
    body: "Someone is close.",
    severity: "urgent",
  });
  assert.equal(game.data?.kind, "proximity-warning");
});

test("notification adapter creates a lock-screen gameplay channel", async () => {
  let channel: Record<string, unknown> | undefined;
  let channelId = "";
  const client = createExpoNotificationsClient({
    async getPermissionsAsync() {
      return { status: "granted" };
    },
    async requestPermissionsAsync() {
      return { status: "granted" };
    },
    async setNotificationChannelAsync(id, value) {
      channelId = id;
      channel = value;
    },
    async scheduleNotificationAsync(request) {
      assert.equal(request.trigger, null);
      assert.equal(request.content.title, "Player nearby");
      return "note-1";
    },
    AndroidImportance: { HIGH: 4 },
    AndroidNotificationVisibility: { PUBLIC: 1 },
  });
  await client.ensureGameplayChannel();
  await client.present({
    kind: "proximity-warning",
    title: "Player nearby",
    body: "Someone is close.",
    severity: "urgent",
  });
  assert.equal(channelId, GAMEPLAY_CHANNEL_ID);
  assert.equal(channel?.importance, 4);
  assert.equal(channel?.lockscreenVisibility, 1);
});

test("browser geolocation watches and can be stopped", () => {
  let cleared = 0;
  const browser = createBrowserGeolocation({
    watchPosition(success) {
      success({
        coords: { latitude: 1, longitude: 2, accuracy: 5, altitude: null, heading: null, speed: null },
        timestamp: 10,
      });
      return 7;
    },
    clearWatch(id) {
      cleared = id;
    },
  });
  let seen = 0;
  const watch = browser.watchPosition(
    (fix) => {
      seen = fix.coords.latitude;
    },
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 0, timeout: 1_000 },
  );
  watch.stop();
  assert.equal(seen, 1);
  assert.equal(cleared, 7);
});
