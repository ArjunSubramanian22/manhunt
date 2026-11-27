import {
  createBrowserGeolocation,
  createExpoLocationClient,
  createExpoNotificationsClient,
  createFetchTransport,
  createHttpLeaseRenewer,
  createHttpTokenRefresher,
  createMemoryStore,
  createSecureStoreAdapter,
  createWebStorageStore,
  type ExpoLocationLike,
  type ExpoNotificationsLike,
  type ExpoTaskManagerLike,
  type GeolocationLike,
  type SecureStoreLike,
} from "./adapters";
import { BACKGROUND_LOCATION_TASK, DEFAULT_TRACKING_POLICY } from "./constants";
import { LocationError } from "./errors";
import { LocationTrackingService, type LocationServiceDeps } from "./service";
import { bindHuntLocationService, installBackgroundLocationTask } from "./task";
import type {
  BatteryOptimizationClient,
  BrowserGeolocationClient,
  KeyValueStore,
  LeaseRenewer,
  LocationLogger,
  LocationTransport,
  PlatformName,
  RetryPolicy,
  TokenRefresher,
  TrackingPolicy,
  WakeLockController,
} from "./types";
import {
  createScreenWakeLock,
  type VisibilityDocumentLike,
  type WakeLockNavigatorLike,
} from "./wakeLock";

export interface CreateHuntLocationInput {
  platform: PlatformName;
  transport?: LocationTransport;
  location?: ExpoLocationLike;
  taskManager?: ExpoTaskManagerLike;
  secureStore?: SecureStoreLike;
  notifications?: ExpoNotificationsLike;
  secretStore?: KeyValueStore;
  stateStore?: KeyValueStore;
  tokenRefresher?: TokenRefresher;
  leaseRenewer?: LeaseRenewer;
  geolocation?: GeolocationLike;
  browserGeolocation?: BrowserGeolocationClient;
  wakeLock?: WakeLockController;
  wakeLockNavigator?: WakeLockNavigatorLike;
  visibilityDocument?: VisibilityDocumentLike;
  webStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  batteryOptimization?: BatteryOptimizationClient;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  logger?: LocationLogger;
  policy?: Partial<Omit<TrackingPolicy, "retry">> & { retry?: Partial<RetryPolicy> };
  createSubmissionId?: () => string;
}

export interface HuntLocationController {
  readonly taskName: string;
  readonly service: LocationTrackingService;
  installBackgroundTask(): void;
}

export function createHuntLocation(input: CreateHuntLocationInput): HuntLocationController {
  const now = input.now ?? ((): number => Date.now());
  const policy: TrackingPolicy = {
    ...DEFAULT_TRACKING_POLICY,
    ...input.policy,
    retry: {
      ...DEFAULT_TRACKING_POLICY.retry,
      ...input.policy?.retry,
    },
  };
  const secretStore =
    input.secretStore ??
    (input.secureStore
      ? createSecureStoreAdapter(input.secureStore, { maxBytes: policy.secureValueMaxBytes })
      : createMemoryStore());
  const state = resolveStateStore(input);
  const browserGeolocation =
    input.browserGeolocation ??
    (input.geolocation
      ? createBrowserGeolocation(input.geolocation)
      : defaultBrowserGeolocation(input.platform));
  const wakeLock =
    input.wakeLock ??
    (input.platform === "web"
      ? createScreenWakeLock(
          input.wakeLockNavigator ?? (globalNavigator() as WakeLockNavigatorLike | undefined),
          input.visibilityDocument ?? globalDocument(),
        )
      : undefined);

  const deps: LocationServiceDeps = {
    platform: input.platform,
    policy,
    secretStore,
    stateStore: state.store,
    transport: input.transport ?? createFetchTransport(),
    tokenRefresher: input.tokenRefresher ?? createHttpTokenRefresher(globalThis.fetch.bind(globalThis), now),
    leaseRenewer: input.leaseRenewer ?? createHttpLeaseRenewer(),
    allowLeaseRenewalWithoutUrl: Boolean(input.leaseRenewer),
    nativeLocation: input.location ? createExpoLocationClient(input.location) : undefined,
    taskManager: input.taskManager,
    notifications: input.notifications ? createExpoNotificationsClient(input.notifications) : undefined,
    geolocation: browserGeolocation,
    wakeLock,
    batteryOptimization: input.batteryOptimization,
    now,
    sleep: input.sleep ?? delay,
    random: input.random ?? Math.random,
    logger: input.logger ?? ((): void => undefined),
    createSubmissionId:
      input.createSubmissionId ??
      ((): string => `loc_${now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`),
    statePersistence: state.persistence,
  };
  const service = new LocationTrackingService(deps);
  bindHuntLocationService(service);
  return {
    taskName: BACKGROUND_LOCATION_TASK,
    service,
    installBackgroundTask(): void {
      if (!input.taskManager) {
        throw new LocationError(
          "not-configured",
          "Pass expo-task-manager before installing the background location task.",
        );
      }
      installBackgroundLocationTask(input.taskManager);
    },
  };
}

function resolveStateStore(input: CreateHuntLocationInput): {
  store: KeyValueStore;
  persistence: "memory" | "persistent";
} {
  if (input.stateStore) {
    return { store: input.stateStore, persistence: "persistent" };
  }
  if (input.platform === "web") {
    const storage = input.webStorage !== undefined ? input.webStorage : globalSessionStorage();
    return {
      store: createWebStorageStore(storage),
      persistence: storage ? "persistent" : "memory",
    };
  }
  return { store: createMemoryStore(), persistence: "memory" };
}

function defaultBrowserGeolocation(platform: PlatformName): BrowserGeolocationClient | undefined {
  if (platform !== "web") {
    return undefined;
  }
  const nav = globalNavigator();
  if (!nav || !("geolocation" in nav) || !nav.geolocation) {
    return undefined;
  }
  return createBrowserGeolocation(nav.geolocation as GeolocationLike);
}

function globalNavigator(): (WakeLockNavigatorLike & { geolocation?: GeolocationLike }) | undefined {
  if (typeof navigator === "undefined") {
    return undefined;
  }
  return navigator as WakeLockNavigatorLike & { geolocation?: GeolocationLike };
}

function globalDocument(): VisibilityDocumentLike | undefined {
  if (typeof document === "undefined") {
    return undefined;
  }
  return document as VisibilityDocumentLike;
}

function globalSessionStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  if (typeof sessionStorage === "undefined") {
    return null;
  }
  return sessionStorage;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
