import { STORAGE_KEYS } from "./constants";
import { LocationError } from "./errors";
import { parseLease } from "./lease";
import { parseSession } from "./session";
import type {
  AuthSession,
  BatteryOptimizationState,
  EndpointConfig,
  FixCursor,
  GeoSample,
  KeyValueStore,
  QueuedFix,
  TrackingLease,
  TrackingMode,
  TrackingStopReason,
  WakeLockState,
} from "./types";

export interface PersistedRuntime {
  desired: boolean;
  mode: TrackingMode;
  startedAtMs: number | null;
  stopReason: TrackingStopReason | null;
  lastSubmittedAtMs: number | null;
  lastAccuracyMeters: number | null;
  lastError: string | null;
  batteryOptimization: BatteryOptimizationState;
  wakeLock: WakeLockState;
  backgroundEnabled: boolean;
  preciseLocation: boolean | null;
  gameId: string | null;
  playerId: string | null;
  leaseExpiresAtMs: number | null;
  warning: string | null;
  phase: "idle" | "starting" | "tracking" | "stopping" | "stopped" | "error";
}

export function emptyRuntime(): PersistedRuntime {
  return {
    desired: false,
    mode: "background",
    startedAtMs: null,
    stopReason: null,
    lastSubmittedAtMs: null,
    lastAccuracyMeters: null,
    lastError: null,
    batteryOptimization: "unknown",
    wakeLock: "not-requested",
    backgroundEnabled: false,
    preciseLocation: null,
    gameId: null,
    playerId: null,
    leaseExpiresAtMs: null,
    warning: null,
    phase: "idle",
  };
}

export class TrackingRepository {
  private readonly secrets: KeyValueStore;
  private readonly state: KeyValueStore;

  constructor(secrets: KeyValueStore, state: KeyValueStore) {
    this.secrets = secrets;
    this.state = state;
  }

  async saveSession(session: AuthSession, maxBytes: number): Promise<AuthSession> {
    const stored = toStoredSession(session);
    try {
      await writeJson(this.secrets, STORAGE_KEYS.session, stored, maxBytes);
      return session;
    } catch (error) {
      if (!(error instanceof LocationError) || error.code !== "value-too-large" || !session.refreshToken) {
        throw error;
      }
      const omitted: StoredSession = { ...stored, accessToken: "", accessTokenOmitted: true };
      await writeJson(this.secrets, STORAGE_KEYS.session, omitted, maxBytes);
      return { ...session, accessToken: "" };
    }
  }

  async loadSession(): Promise<AuthSession | null> {
    const parsed = await readJson(this.secrets, STORAGE_KEYS.session, parseStoredSession);
    if (!parsed) {
      return null;
    }
    return {
      userId: parsed.userId,
      accessToken: parsed.accessTokenOmitted ? "" : parsed.accessToken,
      refreshToken: parsed.refreshToken,
      accessTokenExpiresAtMs: parsed.accessTokenExpiresAtMs,
      tokenType: parsed.tokenType,
    };
  }

  async clearSession(): Promise<void> {
    await this.secrets.deleteItem(STORAGE_KEYS.session);
  }

  async saveLease(lease: TrackingLease, maxBytes: number): Promise<void> {
    await writeJson(this.secrets, STORAGE_KEYS.lease, lease, maxBytes);
  }

  async loadLease(): Promise<TrackingLease | null> {
    return readJson(this.secrets, STORAGE_KEYS.lease, parseLease);
  }

  async clearLease(): Promise<void> {
    await this.secrets.deleteItem(STORAGE_KEYS.lease);
  }

  async saveEndpoint(endpoint: EndpointConfig, maxBytes: number): Promise<void> {
    await writeJson(this.secrets, STORAGE_KEYS.endpoint, endpoint, maxBytes);
  }

  async loadEndpoint(): Promise<EndpointConfig | null> {
    return readJson(this.secrets, STORAGE_KEYS.endpoint, parseEndpoint);
  }

  async clearEndpoint(): Promise<void> {
    await this.secrets.deleteItem(STORAGE_KEYS.endpoint);
  }

  async saveCursor(cursor: FixCursor | null): Promise<void> {
    if (!cursor) {
      await this.state.deleteItem(STORAGE_KEYS.cursor);
      return;
    }
    await writeJson(this.state, STORAGE_KEYS.cursor, cursor, null);
  }

  async loadCursor(): Promise<FixCursor | null> {
    return readJson(this.state, STORAGE_KEYS.cursor, parseCursor);
  }

  async loadQueue(): Promise<QueuedFix[]> {
    const queue = await readJson(this.state, STORAGE_KEYS.queue, parseQueue);
    return queue ?? [];
  }

  async saveQueue(queue: QueuedFix[], limit: number): Promise<QueuedFix[]> {
    const trimmed = queue.slice(-limit);
    try {
      await writeJson(this.state, STORAGE_KEYS.queue, trimmed, null);
      return trimmed;
    } catch (error) {
      if (!(error instanceof LocationError) || error.code !== "value-too-large") {
        throw error;
      }
      let next = trimmed.slice();
      while (next.length > 0) {
        next = next.slice(1);
        try {
          await writeJson(this.state, STORAGE_KEYS.queue, next, null);
          return next;
        } catch (inner) {
          if (!(inner instanceof LocationError) || inner.code !== "value-too-large") {
            throw inner;
          }
        }
      }
      await this.state.deleteItem(STORAGE_KEYS.queue);
      return [];
    }
  }

  async clearQueue(): Promise<void> {
    await this.state.deleteItem(STORAGE_KEYS.queue);
  }

  async saveRuntime(runtime: PersistedRuntime): Promise<void> {
    await writeJson(this.state, STORAGE_KEYS.runtime, runtime, null);
  }

  async loadRuntime(): Promise<PersistedRuntime> {
    return (await readJson(this.state, STORAGE_KEYS.runtime, parseRuntime)) ?? emptyRuntime();
  }

  async loadAlertLog(): Promise<Record<string, number>> {
    return (await readJson(this.state, STORAGE_KEYS.alertLog, parseAlertLog)) ?? {};
  }

  async saveAlertLog(log: Record<string, number>): Promise<void> {
    await writeJson(this.state, STORAGE_KEYS.alertLog, log, null);
  }
}

interface StoredSession extends AuthSession {
  accessTokenOmitted?: boolean;
}

function toStoredSession(session: AuthSession): StoredSession {
  return {
    userId: session.userId,
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    accessTokenExpiresAtMs: session.accessTokenExpiresAtMs,
    tokenType: session.tokenType ?? "Bearer",
  };
}

function parseStoredSession(value: unknown): StoredSession | null {
  const session = parseSession(value);
  if (!session) {
    return null;
  }
  const omitted =
    !!value &&
    typeof value === "object" &&
    (value as Record<string, unknown>).accessTokenOmitted === true;
  return { ...session, accessTokenOmitted: omitted };
}

function parseEndpoint(value: unknown): EndpointConfig | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.submitUrl !== "string" || record.submitUrl.length === 0) {
    return null;
  }
  return {
    submitUrl: record.submitUrl,
    extraHeaders: readHeaders(record.extraHeaders),
    refreshUrl: typeof record.refreshUrl === "string" ? record.refreshUrl : undefined,
    refreshHeaders: readHeaders(record.refreshHeaders),
    renewUrl: typeof record.renewUrl === "string" ? record.renewUrl : undefined,
    renewHeaders: readHeaders(record.renewHeaders),
  };
}

function parseCursor(value: unknown): FixCursor | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.latitude !== "number" ||
    typeof record.longitude !== "number" ||
    typeof record.recordedAtMs !== "number" ||
    typeof record.submittedAtMs !== "number"
  ) {
    return null;
  }
  return {
    latitude: record.latitude,
    longitude: record.longitude,
    recordedAtMs: record.recordedAtMs,
    submittedAtMs: record.submittedAtMs,
  };
}

function parseQueue(value: unknown): QueuedFix[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: QueuedFix[] = [];
  for (const entry of value) {
    const parsed = parseQueuedFix(entry);
    if (parsed) {
      items.push(parsed);
    }
  }
  return items;
}

function parseQueuedFix(value: unknown): QueuedFix | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.submissionId !== "string" || typeof record.heartbeat !== "boolean") {
    return null;
  }
  if (typeof record.enqueuedAtMs !== "number") {
    return null;
  }
  const sample = parseSample(record.sample);
  if (!sample) {
    return null;
  }
  return {
    submissionId: record.submissionId,
    heartbeat: record.heartbeat,
    enqueuedAtMs: record.enqueuedAtMs,
    sample,
  };
}

function parseSample(value: unknown): GeoSample | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.latitude !== "number" || typeof record.longitude !== "number") {
    return null;
  }
  if (typeof record.recordedAtMs !== "number") {
    return null;
  }
  const source = record.source;
  if (source !== "gps" && source !== "network" && source !== "browser" && source !== "unknown") {
    return null;
  }
  return {
    latitude: record.latitude,
    longitude: record.longitude,
    accuracyMeters: typeof record.accuracyMeters === "number" ? record.accuracyMeters : null,
    altitudeMeters: typeof record.altitudeMeters === "number" ? record.altitudeMeters : null,
    altitudeAccuracyMeters:
      typeof record.altitudeAccuracyMeters === "number" ? record.altitudeAccuracyMeters : null,
    speedMps: typeof record.speedMps === "number" ? record.speedMps : null,
    headingDegrees: typeof record.headingDegrees === "number" ? record.headingDegrees : null,
    recordedAtMs: record.recordedAtMs,
    mocked: record.mocked === true,
    source,
  };
}

function parseRuntime(value: unknown): PersistedRuntime | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const base = emptyRuntime();
  if (typeof record.desired === "boolean") {
    base.desired = record.desired;
  }
  if (record.mode === "background" || record.mode === "foreground") {
    base.mode = record.mode;
  }
  if (record.phase === "idle" || record.phase === "starting" || record.phase === "tracking" || record.phase === "stopping" || record.phase === "stopped" || record.phase === "error") {
    base.phase = record.phase;
  }
  base.startedAtMs = numberOrNull(record.startedAtMs);
  base.lastSubmittedAtMs = numberOrNull(record.lastSubmittedAtMs);
  base.lastAccuracyMeters = numberOrNull(record.lastAccuracyMeters);
  base.leaseExpiresAtMs = numberOrNull(record.leaseExpiresAtMs);
  base.gameId = stringOrNull(record.gameId);
  base.playerId = stringOrNull(record.playerId);
  base.lastError = stringOrNull(record.lastError);
  base.warning = stringOrNull(record.warning);
  base.backgroundEnabled = record.backgroundEnabled === true;
  base.preciseLocation = record.preciseLocation === true ? true : record.preciseLocation === false ? false : null;
  if (record.batteryOptimization === "ignored" || record.batteryOptimization === "restricted" || record.batteryOptimization === "unknown") {
    base.batteryOptimization = record.batteryOptimization;
  }
  if (
    record.wakeLock === "active" ||
    record.wakeLock === "unsupported" ||
    record.wakeLock === "released" ||
    record.wakeLock === "pending" ||
    record.wakeLock === "not-requested"
  ) {
    base.wakeLock = record.wakeLock;
  }
  if (isStopReason(record.stopReason)) {
    base.stopReason = record.stopReason;
  }
  return base;
}

function parseAlertLog(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const next: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "number" && Number.isFinite(entry)) {
      next[key] = entry;
    }
  }
  return next;
}

function isStopReason(value: unknown): value is TrackingStopReason {
  return (
    value === "left-game" ||
    value === "game-ended" ||
    value === "lease-expired" ||
    value === "permission-revoked" ||
    value === "user-stopped" ||
    value === "sign-out" ||
    value === "session-expired" ||
    value === "replaced" ||
    value === "error"
  );
}

function readHeaders(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const headers: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") {
      headers[key] = entry;
    }
  }
  return headers;
}

async function readJson<T>(store: KeyValueStore, key: string, parse: (value: unknown) => T | null): Promise<T | null> {
  const raw = await store.getItem(key);
  if (raw == null || raw.length === 0) {
    return null;
  }
  try {
    return parse(JSON.parse(raw) as unknown);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new LocationError("persistence-corrupt", `Stored ${key} could not be read.`);
    }
    throw error;
  }
}

async function writeJson(store: KeyValueStore, key: string, value: unknown, maxBytes: number | null): Promise<void> {
  const serialized = JSON.stringify(value);
  if (maxBytes != null && utf8Bytes(serialized) > maxBytes) {
    throw new LocationError(
      "value-too-large",
      `Stored ${key} is ${utf8Bytes(serialized)} bytes, above the ${maxBytes}-byte secure storage limit.`,
    );
  }
  await store.setItem(key, serialized);
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}
