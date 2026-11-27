import { LocationError } from "./errors";
import type { TrackingLease } from "./types";

export function isLeaseActive(lease: TrackingLease, nowMs: number): boolean {
  return nowMs < lease.expiresAtMs;
}

export function leaseNeedsRenewal(lease: TrackingLease, nowMs: number, renewWithinMs: number): boolean {
  return lease.expiresAtMs - nowMs <= renewWithinMs;
}

export function assertValidLease(lease: TrackingLease, nowMs: number): void {
  if (!isNonEmpty(lease.leaseId) || !isNonEmpty(lease.gameId) || !isNonEmpty(lease.playerId)) {
    throw new LocationError(
      "lease-invalid",
      "The tracking lease is missing a game, player, or lease id.",
    );
  }
  if (!Number.isFinite(lease.issuedAtMs) || !Number.isFinite(lease.expiresAtMs)) {
    throw new LocationError("lease-invalid", "The tracking lease has an invalid expiry.");
  }
  if (lease.expiresAtMs <= lease.issuedAtMs) {
    throw new LocationError("lease-invalid", "The tracking lease expires before it was issued.");
  }
  if (!isLeaseActive(lease, nowMs)) {
    throw new LocationError(
      "lease-expired",
      "This game's location lease has expired. Tracking is off until you rejoin.",
      "retry",
    );
  }
}

export function samePlayerLease(current: TrackingLease, next: TrackingLease): boolean {
  return current.gameId === next.gameId && current.playerId === next.playerId;
}

export function parseLease(value: unknown): TrackingLease | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const leaseId = readString(record, "leaseId");
  const gameId = readString(record, "gameId");
  const playerId = readString(record, "playerId");
  const issuedAtMs = readTime(record, "issuedAtMs", "issuedAt");
  const expiresAtMs = readTime(record, "expiresAtMs", "expiresAt");
  if (!leaseId || !gameId || !playerId || issuedAtMs == null || expiresAtMs == null) {
    return null;
  }
  if (expiresAtMs <= issuedAtMs) {
    return null;
  }
  const leaseToken = readString(record, "leaseToken");
  return {
    leaseId,
    gameId,
    playerId,
    issuedAtMs,
    expiresAtMs,
    leaseToken,
  };
}

function readTime(record: Record<string, unknown>, msKey: string, isoKey: string): number | null {
  const ms = record[msKey];
  if (typeof ms === "number" && Number.isFinite(ms)) {
    return ms;
  }
  const iso = record[isoKey];
  if (typeof iso === "string") {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}
