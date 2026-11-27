import assert from "node:assert/strict";
import { test } from "node:test";
import { assertValidLease, isLeaseActive, leaseNeedsRenewal, parseLease } from "../../src/services/location/lease";
import { LocationError } from "../../src/services/location/errors";
import { lease } from "./helpers.ts";

const now = 1_700_000_000_000;

test("a lease is active until the instant it expires", () => {
  const active = lease(now, 30_000);
  assert.equal(isLeaseActive(active, active.expiresAtMs - 1), true);
  assert.equal(isLeaseActive(active, active.expiresAtMs), false);
  assert.doesNotThrow(() => assertValidLease(active, now));
});

test("renewal is requested inside the renewal window", () => {
  const active = lease(now, 30_000);
  assert.equal(leaseNeedsRenewal(active, now, 60_000), true);
  assert.equal(leaseNeedsRenewal(active, now, 10_000), false);
});

test("incomplete and inverted leases are rejected", () => {
  assert.throws(() => assertValidLease({ ...lease(now), gameId: " " }, now), LocationError);
  assert.throws(() => assertValidLease({ ...lease(now), expiresAtMs: lease(now).issuedAtMs }, now), LocationError);
  assert.throws(
    () => assertValidLease({ ...lease(now), issuedAtMs: now - 10_000, expiresAtMs: now - 1 }, now),
    (error: unknown) => error instanceof LocationError && error.code === "lease-expired",
  );
});

test("parses millisecond and ISO lease payloads", () => {
  const parsed = parseLease({
    leaseId: "lease-9",
    gameId: "game-9",
    playerId: "player-9",
    issuedAt: new Date(now).toISOString(),
    expiresAtMs: now + 5_000,
  });
  assert.equal(parsed?.leaseId, "lease-9");
  assert.equal(parsed?.issuedAtMs, now);
  assert.equal(parseLease({ leaseId: "x" }), null);
});
