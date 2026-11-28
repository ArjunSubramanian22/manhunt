import type { RetryPolicy } from "./types";

const RETRYABLE_STATUSES = new Set([0, 408, 429, 500, 502, 503, 504]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

export function backoffDelayMs(
  retryIndex: number,
  policy: Pick<RetryPolicy, "baseDelayMs" | "maxDelayMs">,
  random: () => number,
): number {
  const exponential = policy.baseDelayMs * 2 ** Math.max(0, retryIndex - 1);
  const capped = Math.min(policy.maxDelayMs, exponential);
  const jitter = capped * 0.2 * (random() * 2 - 1);
  return Math.max(0, Math.round(capped + jitter));
}

const LEASE_MARKERS = ["lease_expired", "lease-expired", "tracking_lease_expired"];

export function bodyIndicatesLeaseExpiry(bodyText: string): boolean {
  const normalized = bodyText.toLowerCase();
  return LEASE_MARKERS.some((marker) => normalized.includes(marker));
}

export function bodyIndicatesDeadlock(bodyText: string): boolean {
  return bodyText.toLowerCase().includes("deadlock");
}

export function interpretHttpResult(
  status: number,
  bodyText: string,
): { ok: boolean; retryable: boolean; leaseExpired: boolean; unauthorized: boolean } {
  const leaseExpired = status === 410 || bodyIndicatesLeaseExpiry(bodyText);
  const unauthorized = status === 401;
  const ok = status >= 200 && status < 300;
  return {
    ok,
    leaseExpired,
    unauthorized,
    retryable: !ok && !leaseExpired && !unauthorized && (isRetryableStatus(status) || bodyIndicatesDeadlock(bodyText)),
  };
}
