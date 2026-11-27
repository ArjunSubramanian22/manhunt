import type { GeoSample, SampleRejectReason, TrackingPolicy, ValidatedSample } from "./types";

export function validateSample(
  sample: GeoSample,
  nowMs: number,
  policy: Pick<
    TrackingPolicy,
    | "maxAccuracyMeters"
    | "rejectMissingAccuracy"
    | "rejectMocked"
    | "rejectNullIsland"
    | "maxSampleAgeMs"
    | "futureSkewMs"
  >,
): ValidatedSample {
  const ageMs = nowMs - sample.recordedAtMs;
  const rejectReason = rejectionReason(sample, ageMs, policy);
  return {
    ...sample,
    ageMs,
    accepted: rejectReason == null,
    rejectReason,
  };
}

function rejectionReason(
  sample: GeoSample,
  ageMs: number,
  policy: Pick<
    TrackingPolicy,
    | "maxAccuracyMeters"
    | "rejectMissingAccuracy"
    | "rejectMocked"
    | "rejectNullIsland"
    | "maxSampleAgeMs"
    | "futureSkewMs"
  >,
): SampleRejectReason | undefined {
  if (!Number.isFinite(sample.latitude) || !Number.isFinite(sample.longitude)) {
    return "out-of-range";
  }
  if (sample.latitude < -90 || sample.latitude > 90 || sample.longitude < -180 || sample.longitude > 180) {
    return "out-of-range";
  }
  if (policy.rejectNullIsland && sample.latitude === 0 && sample.longitude === 0) {
    return "null-island";
  }
  if (policy.rejectMocked && sample.mocked) {
    return "mocked";
  }
  if (ageMs > policy.maxSampleAgeMs) {
    return "stale";
  }
  if (ageMs < -policy.futureSkewMs) {
    return "future";
  }
  const accuracy = sample.accuracyMeters;
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy <= 0) {
    if (policy.rejectMissingAccuracy) {
      return "accuracy-missing";
    }
    return undefined;
  }
  if (accuracy > policy.maxAccuracyMeters) {
    return "accuracy-too-poor";
  }
  return undefined;
}
