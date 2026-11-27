import type { LocationErrorCode } from "./errors";

export type PlatformName = "ios" | "android" | "web";

export type TrackingMode = "background" | "foreground";

export type TrackingStopReason =
  | "left-game"
  | "game-ended"
  | "lease-expired"
  | "permission-revoked"
  | "user-stopped"
  | "sign-out"
  | "session-expired"
  | "replaced"
  | "error";

export type PermissionLevel = "granted" | "denied" | "undetermined";

export type SampleSource = "gps" | "network" | "browser" | "unknown";

export type SampleRejectReason =
  | "out-of-range"
  | "null-island"
  | "accuracy-missing"
  | "accuracy-too-poor"
  | "stale"
  | "future"
  | "mocked"
  | "lease-expired";

export type GameplayAlertKind =
  | "game-started"
  | "game-ended"
  | "game-paused"
  | "role-assigned"
  | "proximity-warning"
  | "player-eliminated"
  | "tracking-interrupted"
  | "location-stale"
  | "lease-expired"
  | "session-expired"
  | "permission-revoked"
  | "mocked-location-rejected"
  | "battery-optimization-risk";

export type GameplaySeverity = "info" | "warning" | "urgent";

export type WakeLockState =
  | "active"
  | "unsupported"
  | "released"
  | "pending"
  | "not-requested";

export type BatteryOptimizationState = "ignored" | "restricted" | "unknown";

export interface GeoSample {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  altitudeMeters: number | null;
  altitudeAccuracyMeters: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  recordedAtMs: number;
  mocked: boolean;
  source: SampleSource;
}

export interface ValidatedSample extends GeoSample {
  ageMs: number;
  accepted: boolean;
  rejectReason?: SampleRejectReason;
}

export interface TrackingLease {
  leaseId: string;
  gameId: string;
  playerId: string;
  issuedAtMs: number;
  expiresAtMs: number;
  leaseToken?: string;
}

export interface AuthSession {
  userId: string;
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresAtMs?: number;
  tokenType?: string;
}

export interface EndpointConfig {
  submitUrl: string;
  extraHeaders?: Record<string, string>;
  refreshUrl?: string;
  refreshHeaders?: Record<string, string>;
  renewUrl?: string;
  renewHeaders?: Record<string, string>;
}

export interface LocationSubmitBody {
  submissionId: string;
  gameId: string;
  playerId: string;
  leaseId: string;
  leaseToken?: string;
  userId: string;
  recordedAt: string;
  submittedAt: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  altitudeMeters: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  ageMs: number;
  mocked: boolean;
  heartbeat: boolean;
  batteryOptimized: boolean;
  source: SampleSource;
  platform: PlatformName;
}

export interface LocationSubmitRequest {
  url: string;
  body: LocationSubmitBody;
  accessToken: string;
  tokenType: string;
  extraHeaders?: Record<string, string>;
  timeoutMs: number;
  submissionId: string;
}

export interface LocationSubmitResult {
  ok: boolean;
  status: number;
  retryable: boolean;
  leaseExpired?: boolean;
  unauthorized?: boolean;
}

export interface LocationTransport {
  submit(request: LocationSubmitRequest): Promise<LocationSubmitResult>;
}

export interface TokenRefresher {
  refresh(session: AuthSession, endpoint: EndpointConfig): Promise<AuthSession>;
}

export interface LeaseRenewer {
  renew(input: {
    session: AuthSession;
    lease: TrackingLease;
    endpoint: EndpointConfig;
  }): Promise<TrackingLease>;
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  budgetMs: number;
  requestTimeoutMs: number;
}

export interface TrackingPolicy {
  maxAccuracyMeters: number;
  rejectMissingAccuracy: boolean;
  rejectMocked: boolean;
  rejectNullIsland: boolean;
  maxSampleAgeMs: number;
  futureSkewMs: number;
  movingDistanceMeters: number;
  movingTimeIntervalMs: number;
  movingSpeedMps: number;
  stationaryHeartbeatMs: number;
  retry: RetryPolicy;
  queueLimit: number;
  alertCooldownMs: number;
  renewWithinMs: number;
  tokenRefreshSkewMs: number;
  requirePrecise: boolean;
  secureValueMaxBytes: number;
}

export interface FixCursor {
  latitude: number;
  longitude: number;
  recordedAtMs: number;
  submittedAtMs: number;
}

export interface QueuedFix {
  submissionId: string;
  sample: GeoSample;
  heartbeat: boolean;
  enqueuedAtMs: number;
}

export interface GameplayAlert {
  kind: GameplayAlertKind;
  title: string;
  body: string;
  severity: GameplaySeverity;
  data?: Record<string, string>;
}

export interface TrackingStatus {
  phase: "idle" | "starting" | "tracking" | "stopping" | "stopped" | "error";
  platform: PlatformName;
  gameId: string | null;
  playerId: string | null;
  leaseExpiresAtMs: number | null;
  backgroundEnabled: boolean;
  wakeLock: WakeLockState;
  lastSubmittedAtMs: number | null;
  lastAccuracyMeters: number | null;
  queuedCount: number;
  stopReason: TrackingStopReason | null;
  batteryOptimization: BatteryOptimizationState;
  preciseLocation: boolean | null;
  statePersistence: "memory" | "persistent";
  message: string | null;
  warning: string | null;
  recentRejections: SampleRejectReason[];
}

export interface NativePermissionResponse {
  status: PermissionLevel;
  granted: boolean;
  canAskAgain: boolean;
  ios?: {
    scope?: "whenInUse" | "always" | "none";
    accuracy?: "full" | "reduced";
  };
  android?: {
    accuracy?: "fine" | "coarse" | "none";
  };
}

export interface RawLocationFix {
  coords: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    altitude?: number | null;
    altitudeAccuracy?: number | null;
    heading?: number | null;
    speed?: number | null;
  };
  timestamp: number;
  mocked?: boolean;
}

export interface NativeLocationTaskOptions {
  accuracy: number;
  timeInterval: number;
  distanceInterval: number;
  deferredUpdatesInterval: number;
  deferredUpdatesDistance: number;
  pausesUpdatesAutomatically: false;
  showsBackgroundLocationIndicator: true;
  activityType: number;
  mayShowUserSettingsDialog: boolean;
  foregroundService: {
    notificationTitle: string;
    notificationBody: string;
    notificationColor: string;
    killServiceOnDestroy: false;
  };
}

export interface NativeLocationClient {
  hasServicesEnabled(): Promise<boolean>;
  getForegroundPermission(): Promise<NativePermissionResponse>;
  requestForegroundPermission(): Promise<NativePermissionResponse>;
  getBackgroundPermission(): Promise<NativePermissionResponse>;
  requestBackgroundPermission(): Promise<NativePermissionResponse>;
  startUpdates(taskName: string, options: NativeLocationTaskOptions): Promise<void>;
  stopUpdates(taskName: string): Promise<void>;
  hasStartedUpdates(taskName: string): Promise<boolean>;
  watchPosition(
    options: { accuracy: number; timeInterval: number; distanceInterval: number },
    onFix: (fix: RawLocationFix) => void,
    onError: (error: { code: number; message: string }) => void,
  ): Promise<{ remove(): void }>;
}

export interface PermissionSnapshot {
  servicesEnabled: boolean;
  foreground: PermissionLevel;
  background: PermissionLevel;
  canAskAgainForeground: boolean;
  canAskAgainBackground: boolean;
  precise: boolean | null;
  canTrackInBackground: boolean;
  gameplayReady: boolean;
  blockedReason:
    | "services-disabled"
    | "foreground-denied"
    | "background-denied"
    | "reduced-accuracy"
    | null;
}

export interface NotificationClient {
  getPermission(): Promise<PermissionLevel>;
  requestPermission(): Promise<PermissionLevel>;
  ensureGameplayChannel(): Promise<void>;
  present(alert: GameplayAlert): Promise<void>;
}

export interface BatteryOptimizationClient {
  getState(): Promise<BatteryOptimizationState>;
  requestExemption?(): Promise<void>;
}

export interface BrowserGeolocationClient {
  watchPosition(
    onFix: (fix: RawLocationFix) => void,
    onError: (error: { code: number; message: string }) => void,
    options: { enableHighAccuracy: boolean; maximumAge: number; timeout: number },
  ): { stop(): void };
}

export interface WakeLockController {
  acquire(): Promise<WakeLockState>;
  release(): Promise<void>;
  readonly state: WakeLockState;
}

export interface StartTrackingInput {
  session: AuthSession;
  lease: TrackingLease;
  endpoint: EndpointConfig;
  mode?: TrackingMode;
}

export interface LocationLogEvent {
  name: string;
  detail?: Record<string, string | number | boolean | null>;
}

export type LocationLogger = (event: LocationLogEvent) => void;

export interface SubmitOutcome {
  outcome: "submitted" | "retry-exhausted" | "rejected" | "unauthorized" | "lease-expired";
  session: AuthSession;
  result: LocationSubmitResult | null;
  attempts: number;
}

export type LocationFailureCode = LocationErrorCode;
