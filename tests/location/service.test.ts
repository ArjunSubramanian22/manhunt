import assert from "node:assert/strict";
import { test } from "node:test";
import { STORAGE_KEYS } from "../../src/services/location/constants";
import { LocationError } from "../../src/services/location/errors";
import type { LocationSubmitResult } from "../../src/services/location/types";
import { createHarness, endpoint, fix, granted, lease, session } from "./helpers.ts";

test("starting background tracking persists the session and starts the foreground service", async () => {
  const harness = createHarness();
  const status = await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  assert.equal(status.phase, "tracking");
  assert.equal(status.backgroundEnabled, true);
  assert.equal(harness.native.calls.includes("start"), true);
  assert.equal(harness.native.options[0]?.pausesUpdatesAutomatically, false);
  assert.equal(harness.native.options[0]?.showsBackgroundLocationIndicator, true);
  assert.equal(harness.native.options[0]?.foregroundService.killServiceOnDestroy, false);
  assert.equal(harness.native.options[0]?.distanceInterval, 0);
  const secret = JSON.stringify(harness.secret.dump());
  const state = JSON.stringify(harness.state.dump());
  assert.equal(secret.includes("access-token"), true);
  assert.equal(state.includes("access-token"), false);
  assert.equal(state.includes("anon-key"), false);
});

test("a second start for the same game renews the lease without restarting GPS", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now(), 60_000),
    endpoint: endpoint(),
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now(), 120_000, { leaseId: "lease-2" }),
    endpoint: endpoint(),
  });
  assert.equal(harness.native.calls.filter((call) => call === "start").length, 1);
  const stored = JSON.parse(harness.secret.dump()[STORAGE_KEYS.lease] ?? "{}") as { leaseId?: string };
  assert.equal(stored.leaseId, "lease-2");
});

test("background permission failure does not start updates", async () => {
  const harness = createHarness();
  harness.native.setBackground({ status: "denied", granted: false, canAskAgain: false });
  await assert.rejects(
    harness.service.start({
      session: session(),
      lease: lease(harness.now()),
      endpoint: endpoint(),
    }),
    (error: unknown) => error instanceof LocationError && error.code === "background-permission-denied",
  );
  assert.equal(harness.native.calls.includes("start"), false);
});

test("reduced accuracy blocks the game", async () => {
  const harness = createHarness({ platform: "android" });
  harness.native.setForeground(granted({ android: { accuracy: "coarse" } }));
  harness.native.setBackground(granted({ android: { accuracy: "coarse" } }));
  await assert.rejects(
    harness.service.start({
      session: session(),
      lease: lease(harness.now()),
      endpoint: endpoint(),
    }),
    (error: unknown) => error instanceof LocationError && error.code === "reduced-accuracy",
  );
  assert.equal(harness.native.calls.includes("start"), false);
});

test("non-HTTPS submission endpoints are rejected", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.start({
      session: session(),
      lease: lease(harness.now()),
      endpoint: endpoint({ submitUrl: "http://game.example/location" }),
    }),
    (error: unknown) => error instanceof LocationError && error.code === "endpoint-invalid",
  );
  assert.equal(harness.native.calls.includes("start"), false);
});

test("a service-role key is rejected", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.start({
      session: session(),
      lease: lease(harness.now()),
      endpoint: endpoint({ extraHeaders: { apikey: "service_role-secret" } }),
    }),
    (error: unknown) => error instanceof LocationError && error.code === "endpoint-invalid",
  );
});

test("leaving or ending a game stops tracking and keeps the session", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  const left = await harness.service.stop("left-game");
  assert.equal(left.stopReason, "left-game");
  assert.equal(left.phase, "stopped");
  assert.equal(harness.native.calls.includes("stop"), true);
  assert.equal(harness.secret.dump()[STORAGE_KEYS.lease], undefined);
  assert.equal(JSON.parse(harness.secret.dump()[STORAGE_KEYS.session] ?? "{}").accessToken, "access-token");

  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  const ended = await harness.service.stop("game-ended");
  assert.equal(ended.stopReason, "game-ended");
  assert.equal(JSON.parse(harness.secret.dump()[STORAGE_KEYS.session] ?? "{}").userId, "user-1");
});

test("signing out clears the saved session", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.stop("sign-out");
  assert.equal(harness.secret.dump()[STORAGE_KEYS.session], undefined);
});

test("a valid fix is submitted with the player token", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(harness.requests.length, 1);
  assert.equal(harness.requests[0]?.accessToken, "access-token");
  assert.equal(harness.requests[0]?.tokenType, "Bearer");
  assert.equal(harness.requests[0]?.url, "https://game.example/location");
  assert.equal(harness.requests[0]?.body.latitude, 30.2672);
  assert.equal(harness.requests[0]?.body.heartbeat, false);
  assert.equal(harness.requests[0]?.extraHeaders?.apikey, "anon-key");
});

test("poor, stale, and mocked fixes are not submitted", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes(
    [
      fix({ timestamp: harness.now(), accuracy: 200 }),
      fix({ timestamp: harness.now() - 50_000 }),
      fix({ timestamp: harness.now(), mocked: true }),
    ],
    "task",
  );
  assert.equal(harness.requests.length, 0);
  const status = await harness.service.getStatus();
  assert.deepEqual(status.recentRejections, ["stale", "accuracy-too-poor", "mocked"]);
  assert.equal(harness.notifications.presented.includes("mocked-location-rejected"), true);
});

test("a stationary player heartbeats instead of uploading every fix", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  harness.setNow(harness.now() + 1_000);
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(harness.requests.length, 1);
  harness.setNow(harness.now() + 25_000);
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(harness.requests.length, 2);
  assert.equal(harness.requests[1]?.body.heartbeat, true);
});

test("retryable failures are retried and then queued", async () => {
  let attempts = 0;
  const harness = createHarness({
    transport: {
      async submit() {
        attempts += 1;
        return { ok: false, status: 0, retryable: true };
      },
    },
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(attempts, 3);
  assert.equal((await harness.service.getStatus()).queuedCount, 1);
});

test("a permanent rejection is not queued", async () => {
  let attempts = 0;
  const harness = createHarness({
    transport: {
      async submit() {
        attempts += 1;
        return { ok: false, status: 422, retryable: false };
      },
    },
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(attempts, 1);
  assert.equal((await harness.service.getStatus()).queuedCount, 0);
});

test("a queued fix is sent later if it is still fresh", async () => {
  const results: LocationSubmitResult[] = [
    { ok: false, status: 0, retryable: true },
    { ok: false, status: 0, retryable: true },
    { ok: false, status: 0, retryable: true },
    { ok: true, status: 200, retryable: false },
  ];
  const ids: string[] = [];
  const harness = createHarness({
    transport: {
      async submit(request) {
        ids.push(request.submissionId);
        return results.shift() ?? { ok: true, status: 200, retryable: false };
      },
    },
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal((await harness.service.getStatus()).queuedCount, 1);
  await harness.service.flushQueue();
  assert.equal((await harness.service.getStatus()).queuedCount, 0);
  assert.equal(ids[0], ids[3]);
});

test("a queued fix is dropped once it is stale", async () => {
  let attempts = 0;
  const harness = createHarness({
    transport: {
      async submit() {
        attempts += 1;
        return { ok: false, status: 0, retryable: true };
      },
    },
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now(), 120_000),
    endpoint: endpoint(),
  });
  const capturedAt = harness.now();
  await harness.service.ingestFixes([fix({ timestamp: capturedAt })], "task");
  harness.setNow(capturedAt + 46_000);
  await harness.service.flushQueue();
  assert.equal(attempts, 3);
  assert.equal((await harness.service.getStatus()).queuedCount, 0);
});

test("an expired lease stops tracking before anything is uploaded", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now(), 1_000),
    endpoint: endpoint(),
  });
  harness.setNow(harness.now() + 1_500);
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(harness.requests.length, 0);
  const status = await harness.service.getStatus();
  assert.equal(status.stopReason, "lease-expired");
  assert.equal(harness.native.calls.includes("stop"), true);
  assert.equal(harness.notifications.presented.includes("lease-expired"), true);
});

test("a lease inside the renewal window is renewed before upload", async () => {
  let renewed = 0;
  const harness = createHarness({
    renewer: {
      async renew({ lease: current }) {
        renewed += 1;
        return { ...current, leaseId: "lease-renewed", expiresAtMs: current.expiresAtMs + 600_000 };
      },
    },
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now(), 30_000),
    endpoint: endpoint(),
  });
  await harness.service.ingestFixes([fix({ timestamp: harness.now() })], "task");
  assert.equal(renewed, 1);
  assert.equal(harness.requests[0]?.body.leaseId, "lease-renewed");
});

test("stopping during a batch does not send the next fix", async () => {
  const harness = createHarness();
  let release: () => void = () => undefined;
  let started: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const opened = new Promise<void>((resolve) => {
    started = resolve;
  });
  let calls = 0;
  const custom = createHarness({
    transport: {
      async submit(request) {
        calls += 1;
        harness.requests.push(request);
        if (calls === 1) {
          started();
          await gate;
        }
        return { ok: true, status: 200, retryable: false };
      },
    },
  });
  await custom.service.start({
    session: session(),
    lease: lease(custom.now()),
    endpoint: endpoint(),
  });
  const ingest = custom.service.ingestFixes(
    [
      fix({ timestamp: custom.now(), longitude: -97.7431 }),
      fix({ timestamp: custom.now(), longitude: -97.74 }),
    ],
    "task",
  );
  await opened;
  const stopped = custom.service.stop("left-game");
  release();
  await ingest;
  await stopped;
  assert.equal(calls, 1);
  assert.equal((await custom.service.getStatus()).stopReason, "left-game");
});

test("launch reconciliation restarts native updates while the lease is valid", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  harness.native.setStarted(false);
  await harness.service.reconcileOnLaunch();
  assert.equal(harness.native.calls.filter((call) => call === "start").length, 2);
  assert.equal((await harness.service.getStatus()).phase, "tracking");
});

test("launch reconciliation stops an expired lease", async () => {
  const harness = createHarness();
  await harness.service.start({
    session: session(),
    lease: lease(harness.now(), 1_000),
    endpoint: endpoint(),
  });
  const starts = harness.native.calls.filter((call) => call === "start").length;
  harness.setNow(harness.now() + 2_000);
  const status = await harness.service.reconcileOnLaunch();
  assert.equal(harness.native.calls.filter((call) => call === "start").length, starts);
  assert.equal(status.stopReason, "lease-expired");
});

test("gameplay alerts are rate limited", async () => {
  const harness = createHarness();
  const alert = {
    kind: "proximity-warning" as const,
    title: "Player nearby",
    body: "Someone is close.",
    severity: "urgent" as const,
  };
  assert.equal(await harness.service.presentGameplayAlert(alert), true);
  assert.equal(await harness.service.presentGameplayAlert(alert), false);
  assert.equal(harness.notifications.presented.length, 1);
});

test("the browser fallback watches position and holds a screen wake lock", async () => {
  let stopped = false;
  let highAccuracy = false;
  const harness = createHarness({
    platform: "web",
    withNative: false,
    geolocation: {
      watchPosition(_onFix, _onError, options) {
        highAccuracy = options.enableHighAccuracy;
        assert.equal(options.maximumAge, 0);
        return {
          stop() {
            stopped = true;
          },
        };
      },
    },
    wakeLock: {
      state: "released",
      async acquire() {
        return "active";
      },
      async release() {
        return undefined;
      },
    },
  });
  const status = await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  assert.equal(highAccuracy, true);
  assert.equal(status.wakeLock, "active");
  assert.equal(status.backgroundEnabled, false);
  assert.match(status.warning ?? "", /Browser tracking stops/);
  await harness.service.stop("game-ended");
  assert.equal(stopped, true);
});

test("web permission denial stops tracking", async () => {
  let onError: (error: { code: number; message: string }) => void = () => undefined;
  const harness = createHarness({
    platform: "web",
    withNative: false,
    geolocation: {
      watchPosition(_onFix, error) {
        onError = error;
        return { stop() {} };
      },
    },
    wakeLock: {
      state: "released",
      async acquire() {
        return "active";
      },
      async release() {
        return undefined;
      },
    },
  });
  await harness.service.start({
    session: session(),
    lease: lease(harness.now()),
    endpoint: endpoint(),
  });
  onError({ code: 1, message: "denied" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const status = await harness.service.getStatus();
  assert.equal(status.stopReason, "permission-revoked");
});
