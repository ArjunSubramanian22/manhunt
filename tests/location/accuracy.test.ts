import assert from "node:assert/strict";
import { test } from "node:test";
import { validateSample } from "../../src/services/location/accuracy";
import { DEFAULT_TRACKING_POLICY } from "../../src/services/location/constants";
import { normalizeFix } from "../../src/services/location/geo";
import { fix } from "./helpers.ts";

const now = 1_700_000_000_000;
const policy = DEFAULT_TRACKING_POLICY;

function sample(overrides: Parameters<typeof fix>[0]) {
  return normalizeFix(fix({ timestamp: now, ...overrides }), "gps");
}

test("accepts a fresh precise fix", () => {
  const result = validateSample(sample({}), now, policy);
  assert.equal(result.accepted, true);
  assert.equal(result.ageMs, 0);
  assert.equal(result.rejectReason, undefined);
});

test("rejects coordinates outside the valid range and null island", () => {
  assert.equal(validateSample(sample({ latitude: 91 }), now, policy).rejectReason, "out-of-range");
  assert.equal(validateSample(sample({ longitude: 181 }), now, policy).rejectReason, "out-of-range");
  assert.equal(
    validateSample(sample({ latitude: 0, longitude: 0 }), now, policy).rejectReason,
    "null-island",
  );
});

test("rejects missing, zero, and poor accuracy", () => {
  assert.equal(validateSample(sample({ accuracy: null }), now, policy).rejectReason, "accuracy-missing");
  assert.equal(validateSample(sample({ accuracy: 0 }), now, policy).rejectReason, "accuracy-missing");
  assert.equal(validateSample(sample({ accuracy: 75 }), now, policy).accepted, true);
  assert.equal(validateSample(sample({ accuracy: 75.1 }), now, policy).rejectReason, "accuracy-too-poor");
});

test("rejects stale fixes and fixes too far in the future", () => {
  const stale = normalizeFix(fix({ timestamp: now - 45_001 }), "gps");
  const future = normalizeFix(fix({ timestamp: now + 5_001 }), "gps");
  const slightFuture = normalizeFix(fix({ timestamp: now + 1_000 }), "gps");
  assert.equal(validateSample(stale, now, policy).rejectReason, "stale");
  assert.equal(validateSample(future, now, policy).rejectReason, "future");
  assert.equal(validateSample(slightFuture, now, policy).accepted, true);
});

test("rejects mocked locations before they can be uploaded", () => {
  assert.equal(validateSample(sample({ mocked: true, accuracy: 500 }), now, policy).rejectReason, "mocked");
});
