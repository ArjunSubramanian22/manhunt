import { createMemoryStore } from "../../src/services/location/adapters";
import { DEFAULT_TRACKING_POLICY } from "../../src/services/location/constants";
import { LocationTrackingService, type LocationServiceDeps } from "../../src/services/location/service";
import type {
  AuthSession,
  EndpointConfig,
  LeaseRenewer,
  LocationSubmitRequest,
  LocationSubmitResult,
  LocationTransport,
  NativeLocationClient,
  NativeLocationTaskOptions,
  NativePermissionResponse,
  NotificationClient,
  PlatformName,
  RawLocationFix,
  TokenRefresher,
  TrackingLease,
  WakeLockController,
} from "../../src/services/location/types";
import type { ExpoTaskManagerLike } from "../../src/services/location/adapters";

export function session(overrides: Partial<AuthSession> = {}): AuthSession {
  return {
    userId: "user-1",
    accessToken: "access-token",
    refreshToken: "refresh-token",
    tokenType: "Bearer",
    ...overrides,
  };
}

export function lease(nowMs: number, expiresInMs = 600_000, overrides: Partial<TrackingLease> = {}): TrackingLease {
  return {
    leaseId: "lease-1",
    gameId: "game-1",
    playerId: "player-1",
    issuedAtMs: nowMs - 1_000,
    expiresAtMs: nowMs + expiresInMs,
    leaseToken: "lease-token",
    ...overrides,
  };
}

export function endpoint(overrides: Partial<EndpointConfig> = {}): EndpointConfig {
  return {
    submitUrl: "https://game.example/location",
    extraHeaders: { apikey: "anon-key" },
    ...overrides,
  };
}

export function fix(input: {
  timestamp: number;
  latitude?: number;
  longitude?: number;
  accuracy?: number | null;
  speed?: number | null;
  mocked?: boolean;
}): RawLocationFix {
  return {
    coords: {
      latitude: input.latitude ?? 30.2672,
      longitude: input.longitude ?? -97.7431,
      accuracy: input.accuracy === undefined ? 8 : input.accuracy,
      altitude: 160,
      altitudeAccuracy: 4,
      heading: 90,
      speed: input.speed === undefined ? 0 : input.speed,
    },
    timestamp: input.timestamp,
    mocked: input.mocked ?? false,
  };
}

export function okResult(status = 200): LocationSubmitResult {
  return { ok: status >= 200 && status < 300, status, retryable: false };
}

export function granted(overrides: Partial<NativePermissionResponse> = {}): NativePermissionResponse {
  return {
    status: "granted",
    granted: true,
    canAskAgain: true,
    ios: { scope: "always", accuracy: "full" },
    android: { accuracy: "fine" },
    ...overrides,
  };
}

export function createNativeFixture(): {
  client: NativeLocationClient;
  calls: string[];
  options: NativeLocationTaskOptions[];
  setStarted: (started: boolean) => void;
  setServices: (enabled: boolean) => void;
  setForeground: (permission: NativePermissionResponse) => void;
  setBackground: (permission: NativePermissionResponse) => void;
  setRequestBackground: (permission: NativePermissionResponse) => void;
} {
  const calls: string[] = [];
  const options: NativeLocationTaskOptions[] = [];
  let started = false;
  let services = true;
  let foreground = granted();
  let background = granted();
  let requestedBackground = granted();
  const client: NativeLocationClient = {
    async hasServicesEnabled() {
      calls.push("services");
      return services;
    },
    async getForegroundPermission() {
      calls.push("get-foreground");
      return foreground;
    },
    async requestForegroundPermission() {
      calls.push("request-foreground");
      foreground = granted();
      return foreground;
    },
    async getBackgroundPermission() {
      calls.push("get-background");
      return background;
    },
    async requestBackgroundPermission() {
      calls.push("request-background");
      background = requestedBackground;
      return background;
    },
    async startUpdates(_taskName, taskOptions) {
      calls.push("start");
      options.push(taskOptions);
      started = true;
    },
    async stopUpdates() {
      calls.push("stop");
      started = false;
    },
    async hasStartedUpdates() {
      calls.push("has-started");
      return started;
    },
    async watchPosition() {
      calls.push("watch");
      return {
        remove() {
          calls.push("unwatch");
        },
      };
    },
  };
  return {
    client,
    calls,
    options,
    setStarted(value) {
      started = value;
    },
    setServices(value) {
      services = value;
    },
    setForeground(permission) {
      foreground = permission;
    },
    setBackground(permission) {
      background = permission;
    },
    setRequestBackground(permission) {
      requestedBackground = permission;
    },
  };
}

export function createNotificationFixture(): NotificationClient & { presented: string[] } {
  const presented: string[] = [];
  return {
    presented,
    async getPermission() {
      return "granted";
    },
    async requestPermission() {
      return "granted";
    },
    async ensureGameplayChannel() {
      return undefined;
    },
    async present(alert) {
      presented.push(alert.kind);
    },
  };
}

export interface Harness {
  service: LocationTrackingService;
  secret: ReturnType<typeof createMemoryStore>;
  state: ReturnType<typeof createMemoryStore>;
  native: ReturnType<typeof createNativeFixture>;
  requests: LocationSubmitRequest[];
  now: () => number;
  setNow: (value: number) => void;
  notifications: NotificationClient & { presented: string[] };
}

export function createHarness(options: {
  platform?: PlatformName;
  transport?: LocationTransport;
  refresher?: TokenRefresher;
  renewer?: LeaseRenewer;
  geolocation?: LocationServiceDeps["geolocation"];
  wakeLock?: WakeLockController;
  taskManager?: ExpoTaskManagerLike;
  batteryOptimization?: LocationServiceDeps["batteryOptimization"];
  withNative?: boolean;
} = {}): Harness {
  let clock = 1_700_000_000_000;
  const secret = createMemoryStore();
  const state = createMemoryStore();
  const native = createNativeFixture();
  const requests: LocationSubmitRequest[] = [];
  const notifications = createNotificationFixture();
  let sequence = 0;
  const transport = options.transport ?? {
    async submit(request) {
      requests.push(request);
      return okResult();
    },
  };
  const service = new LocationTrackingService({
    platform: options.platform ?? "ios",
    policy: DEFAULT_TRACKING_POLICY,
    secretStore: secret,
    stateStore: state,
    transport,
    tokenRefresher: options.refresher,
    leaseRenewer: options.renewer,
    allowLeaseRenewalWithoutUrl: Boolean(options.renewer),
    nativeLocation: options.withNative === false ? undefined : native.client,
    notifications,
    geolocation: options.geolocation,
    wakeLock: options.wakeLock,
    batteryOptimization: options.batteryOptimization,
    taskManager: options.taskManager,
    now: () => clock,
    sleep: async () => undefined,
    random: () => 0.5,
    logger: () => undefined,
    createSubmissionId: () => {
      sequence += 1;
      return `sub-${sequence}`;
    },
    statePersistence: "memory",
  });
  return {
    service,
    secret,
    state,
    native,
    requests,
    notifications,
    now: () => clock,
    setNow(value: number) {
      clock = value;
    },
  };
}
