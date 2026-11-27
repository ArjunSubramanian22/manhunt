import { LocationError } from "./errors";
import type { AuthSession } from "./types";

export function accessTokenUsable(session: AuthSession, nowMs: number, skewMs: number): boolean {
  if (!session.accessToken || session.accessToken.trim().length === 0) {
    return false;
  }
  if (session.accessTokenExpiresAtMs == null) {
    return true;
  }
  return session.accessTokenExpiresAtMs - skewMs > nowMs;
}

export function parseSession(value: unknown): AuthSession | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const userId = readString(record.userId);
  if (!userId) {
    return null;
  }
  const accessToken = readString(record.accessToken) ?? "";
  const refreshToken = readString(record.refreshToken);
  if (accessToken.length === 0 && !refreshToken) {
    return null;
  }
  const expires = record.accessTokenExpiresAtMs;
  const tokenType = readString(record.tokenType);
  return {
    userId,
    accessToken,
    refreshToken,
    tokenType: tokenType ?? "Bearer",
    accessTokenExpiresAtMs: typeof expires === "number" && Number.isFinite(expires) ? expires : undefined,
  };
}

export function parseTokenRefreshPayload(payload: unknown, previous: AuthSession, nowMs: number): AuthSession {
  if (!payload || typeof payload !== "object") {
    throw new LocationError("session-invalid", "The token refresh response was empty.");
  }
  const record = payload as Record<string, unknown>;
  const accessToken = readString(record.access_token) ?? readString(record.accessToken);
  if (!accessToken) {
    throw new LocationError("session-invalid", "The token refresh response did not include an access token.");
  }
  const refreshToken = readString(record.refresh_token) ?? readString(record.refreshToken) ?? previous.refreshToken;
  const expiresIn = readNumber(record.expires_in) ?? readNumber(record.expiresIn);
  const user = record.user;
  const userId =
    user && typeof user === "object"
      ? readString((user as Record<string, unknown>).id) ?? previous.userId
      : previous.userId;
  const tokenType = readString(record.token_type) ?? readString(record.tokenType) ?? previous.tokenType ?? "Bearer";
  return {
    userId,
    accessToken,
    refreshToken,
    tokenType: tokenType.toLowerCase() === "bearer" ? "Bearer" : tokenType,
    accessTokenExpiresAtMs: expiresIn != null ? nowMs + expiresIn * 1000 : previous.accessTokenExpiresAtMs,
  };
}

function readString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return null;
}
