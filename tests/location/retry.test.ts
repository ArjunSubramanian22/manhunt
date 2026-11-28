import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_RETRY_POLICY } from "../../src/services/location/constants";
import { backoffDelayMs, bodyIndicatesLeaseExpiry, interpretHttpResult } from "../../src/services/location/retry";
import { submitWithRetries } from "../../src/services/location/submit";
import type { LocationSubmitResult } from "../../src/services/location/types";
import { endpoint, session } from "./helpers.ts";

test("backoff stays within twenty percent of the capped delay", () => {
  assert.equal(backoffDelayMs(1, DEFAULT_RETRY_POLICY, () => 0.5), 400);
  assert.equal(backoffDelayMs(1, DEFAULT_RETRY_POLICY, () => 0), 320);
  assert.equal(backoffDelayMs(1, DEFAULT_RETRY_POLICY, () => 1), 480);
  assert.equal(backoffDelayMs(2, DEFAULT_RETRY_POLICY, () => 0.5), 800);
});

test("classifies retryable, unauthorized, and lease-expired responses", () => {
  assert.equal(interpretHttpResult(503, "").retryable, true);
  assert.equal(interpretHttpResult(422, "").retryable, false);
  assert.equal(interpretHttpResult(401, "").unauthorized, true);
  assert.equal(interpretHttpResult(410, "").leaseExpired, true);
  assert.equal(interpretHttpResult(403, '{"error":"lease_expired"}').leaseExpired, true);
  assert.equal(interpretHttpResult(403, "forbidden").retryable, false);
  assert.equal(interpretHttpResult(400, '{"message":"deadlock detected"}').retryable, true);
  assert.equal(bodyIndicatesLeaseExpiry("tracking_lease_expired"), true);
});

test("retries a 503 and then succeeds with the same submission", async () => {
  const statuses = [503, 503, 200];
  const seen: string[] = [];
  const sleeps: number[] = [];
  const outcome = await submitWithRetries(
    request(),
    session(),
    endpoint(),
    {
      transport: {
        async submit(value) {
          seen.push(value.submissionId);
          const status = statuses.shift() ?? 200;
          return result(status);
        },
      },
      policy: DEFAULT_RETRY_POLICY,
      tokenRefreshSkewMs: 30_000,
      now: () => 1_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0.5,
    },
  );
  assert.equal(outcome.outcome, "submitted");
  assert.equal(outcome.attempts, 3);
  assert.deepEqual(seen, ["sub-1", "sub-1", "sub-1"]);
  assert.equal(sleeps.length, 2);
});

test("does not retry a permanent client error", async () => {
  let calls = 0;
  const outcome = await submitWithRetries(request(), session(), endpoint(), {
    transport: {
      async submit() {
        calls += 1;
        return result(422);
      },
    },
    policy: DEFAULT_RETRY_POLICY,
    tokenRefreshSkewMs: 30_000,
    now: () => 1_000,
    sleep: async () => undefined,
    random: () => 0.5,
  });
  assert.equal(outcome.outcome, "rejected");
  assert.equal(calls, 1);
});

test("refreshes once after a 401 and retries with the new token", async () => {
  const tokens: string[] = [];
  const outcome = await submitWithRetries(request(), session(), endpoint({ refreshUrl: "https://game.example/refresh" }), {
    transport: {
      async submit(value) {
        tokens.push(value.accessToken);
        if (value.accessToken === "access-token") {
          return { ok: false, status: 401, retryable: false, unauthorized: true };
        }
        return result(200);
      },
    },
    refresher: {
      async refresh(current) {
        return { ...current, accessToken: "next-token" };
      },
    },
    policy: DEFAULT_RETRY_POLICY,
    tokenRefreshSkewMs: 30_000,
    now: () => 1_000,
    sleep: async () => undefined,
    random: () => 0.5,
  });
  assert.equal(outcome.outcome, "submitted");
  assert.deepEqual(tokens, ["access-token", "next-token"]);
  assert.equal(outcome.session.accessToken, "next-token");
});

test("stops when refresh fails", async () => {
  const outcome = await submitWithRetries(
    request(),
    session({ accessToken: "", accessTokenExpiresAtMs: 0 }),
    endpoint(),
    {
      transport: {
        async submit() {
          throw new Error("should not submit");
        },
      },
      refresher: {
        async refresh() {
          throw new Error("nope");
        },
      },
      policy: DEFAULT_RETRY_POLICY,
      tokenRefreshSkewMs: 30_000,
      now: () => 1_000,
      sleep: async () => undefined,
      random: () => 0.5,
    },
  );
  assert.equal(outcome.outcome, "unauthorized");
  assert.equal(outcome.attempts, 0);
});

test("stops retrying once the time budget is exhausted", async () => {
  let now = 0;
  let calls = 0;
  const outcome = await submitWithRetries(request(), session(), endpoint(), {
    transport: {
      async submit() {
        calls += 1;
        now += 12_000;
        return result(503);
      },
    },
    policy: { ...DEFAULT_RETRY_POLICY, budgetMs: 10_000 },
    tokenRefreshSkewMs: 30_000,
    now: () => now,
    sleep: async () => undefined,
    random: () => 0.5,
  });
  assert.equal(outcome.outcome, "retry-exhausted");
  assert.equal(calls, 1);
});

function request() {
  return {
    url: "https://game.example/location",
    submissionId: "sub-1",
    body: {
      submissionId: "sub-1",
      gameId: "game-1",
      playerId: "player-1",
      leaseId: "lease-1",
      userId: "user-1",
      recordedAt: new Date(1_000).toISOString(),
      submittedAt: new Date(1_000).toISOString(),
      latitude: 1,
      longitude: 2,
      accuracyMeters: 5,
      altitudeMeters: null,
      speedMps: null,
      headingDegrees: null,
      ageMs: 0,
      mocked: false,
      heartbeat: false,
      batteryOptimized: false,
      source: "gps" as const,
      platform: "ios" as const,
    },
  };
}

function result(status: number): LocationSubmitResult {
  return {
    ok: status >= 200 && status < 300,
    status,
    retryable: status === 503,
    unauthorized: status === 401,
    leaseExpired: status === 410,
  };
}
