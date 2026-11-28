import { GAMEPLAY_CHANNEL_ID } from "./constants";
import { LocationError } from "./errors";
import { parseLease } from "./lease";
import { bodyIndicatesLeaseExpiry, interpretHttpResult } from "./retry";
import { parseTokenRefreshPayload } from "./session";
import type {
  BrowserGeolocationClient,
  GameplayAlert,
  KeyValueStore,
  LeaseRenewer,
  LocationSubmitResult,
  LocationTransport,
  NativeLocationClient,
  NativeLocationTaskOptions,
  NativePermissionResponse,
  NotificationClient,
  PermissionLevel,
  RawLocationFix,
  TokenRefresher,
  TrackingLease,
} from "./types";

export function createMemoryStore(initial?: Record<string, string>): KeyValueStore & {
  dump(): Record<string, string>;
} {
  const values = new Map(Object.entries(initial ?? {}));
  return {
    async getItem(key) {
      return values.has(key) ? values.get(key)! : null;
    },
    async setItem(key, value) {
      values.set(key, value);
    },
    async deleteItem(key) {
      values.delete(key);
    },
    dump() {
      return Object.fromEntries(values.entries());
    },
  };
}

export function createWebStorageStore(storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null): KeyValueStore {
  if (!storage) {
    return createMemoryStore();
  }
  return {
    async getItem(key) {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    async setItem(key, value) {
      storage.setItem(key, value);
    },
    async deleteItem(key) {
      storage.removeItem(key);
    },
  };
}

export function createJsonFileKeyValueStore(file: {
  read(): Promise<string | null>;
  write(contents: string): Promise<void>;
}): KeyValueStore {
  let chain: Promise<void> = Promise.resolve();
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.then(work, work);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
  const readMap = async (): Promise<Record<string, string>> => {
    const raw = await file.read();
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        next[key] = value;
      }
    }
    return next;
  };
  return {
    getItem: (key) => enqueue(async () => (await readMap())[key] ?? null),
    setItem: (key, value) =>
      enqueue(async () => {
        const map = await readMap();
        map[key] = value;
        await file.write(JSON.stringify(map));
      }),
    deleteItem: (key) =>
      enqueue(async () => {
        const map = await readMap();
        delete map[key];
        await file.write(JSON.stringify(map));
      }),
  };
}

export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: { keychainAccessible?: string }): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
  AFTER_FIRST_UNLOCK?: string;
}

/**
 * iOS keychain items default to WHEN_UNLOCKED, which throws
 * "User interaction is not allowed" when the background location task reads
 * them with the screen locked. AFTER_FIRST_UNLOCK stays readable after the
 * first unlock since boot, including while the screen is locked.
 */
export function createSecureStoreAdapter(
  secureStore: SecureStoreLike,
  options?: { maxBytes?: number },
): KeyValueStore {
  const accessibility = secureStore.AFTER_FIRST_UNLOCK;
  if (!accessibility) {
    throw new LocationError(
      "secure-store-not-configured",
      "SecureStore.AFTER_FIRST_UNLOCK is required so the session can be read while the screen is locked.",
      "retry",
    );
  }
  const maxBytes = options?.maxBytes ?? 2048;
  return {
    async getItem(key) {
      return secureStore.getItemAsync(key);
    },
    async setItem(key, value) {
      const bytes = new TextEncoder().encode(value).length;
      if (bytes > maxBytes) {
        throw new LocationError(
          "value-too-large",
          `Refusing to store ${key}: ${bytes} bytes exceeds the ${maxBytes}-byte keychain budget.`,
        );
      }
      await secureStore.setItemAsync(key, value, { keychainAccessible: accessibility });
    },
    async deleteItem(key) {
      await secureStore.deleteItemAsync(key);
    },
  };
}

export interface ExpoPermissionLike {
  status: string;
  granted?: boolean;
  canAskAgain?: boolean;
  ios?: { scope?: "whenInUse" | "always" | "none"; accuracy?: "full" | "reduced" };
  android?: { accuracy?: "fine" | "coarse" | "none" };
}

export interface ExpoLocationFixLike {
  coords: RawLocationFix["coords"];
  timestamp: number;
  mocked?: boolean;
}

export interface ExpoLocationLike {
  hasServicesEnabledAsync(): Promise<boolean>;
  getForegroundPermissionsAsync(): Promise<ExpoPermissionLike>;
  requestForegroundPermissionsAsync(): Promise<ExpoPermissionLike>;
  getBackgroundPermissionsAsync(): Promise<ExpoPermissionLike>;
  requestBackgroundPermissionsAsync(): Promise<ExpoPermissionLike>;
  startLocationUpdatesAsync(taskName: string, options: NativeLocationTaskOptions): Promise<void>;
  stopLocationUpdatesAsync(taskName: string): Promise<void>;
  hasStartedLocationUpdatesAsync(taskName: string): Promise<boolean>;
  watchPositionAsync(
    options: { accuracy: number; timeInterval: number; distanceInterval: number },
    callback: (location: ExpoLocationFixLike) => void,
  ): Promise<{ remove(): void }>;
}

export function createExpoLocationClient(location: ExpoLocationLike): NativeLocationClient {
  const mapPermission = (response: ExpoPermissionLike): NativePermissionResponse => {
    const status = response.status === "granted" || response.status === "denied" ? response.status : "undetermined";
    return {
      status,
      granted: response.granted === true || status === "granted",
      canAskAgain: response.canAskAgain !== false,
      ios: response.ios,
      android: response.android,
    };
  };
  return {
    hasServicesEnabled: () => location.hasServicesEnabledAsync(),
    getForegroundPermission: async () => mapPermission(await location.getForegroundPermissionsAsync()),
    requestForegroundPermission: async () => mapPermission(await location.requestForegroundPermissionsAsync()),
    getBackgroundPermission: async () => mapPermission(await location.getBackgroundPermissionsAsync()),
    requestBackgroundPermission: async () => mapPermission(await location.requestBackgroundPermissionsAsync()),
    startUpdates: (taskName, options) => location.startLocationUpdatesAsync(taskName, options),
    stopUpdates: (taskName) => location.stopLocationUpdatesAsync(taskName),
    hasStartedUpdates: (taskName) => location.hasStartedLocationUpdatesAsync(taskName),
    async watchPosition(options, onFix, onError) {
      try {
        const subscription = await location.watchPositionAsync(options, (fix) => {
          onFix({ coords: fix.coords, timestamp: fix.timestamp, mocked: fix.mocked });
        });
        return subscription;
      } catch (error) {
        const message = error instanceof Error ? error.message : "watchPosition failed";
        onError({ code: 2, message });
        return { remove() {} };
      }
    },
  };
}

export interface ExpoTaskManagerLike {
  defineTask(
    taskName: string,
    executor: (body: {
      data?: { locations?: ExpoLocationFixLike[] };
      error?: { message?: string } | null;
    }) => void | Promise<void>,
  ): void;
  isTaskDefined(taskName: string): boolean;
  isTaskRegisteredAsync?(taskName: string): Promise<boolean>;
  unregisterTaskAsync?(taskName: string): Promise<void>;
}

export interface ExpoNotificationsLike {
  getPermissionsAsync(): Promise<{ status: string }>;
  requestPermissionsAsync(): Promise<{ status: string }>;
  setNotificationChannelAsync?(id: string, channel: Record<string, unknown>): Promise<unknown>;
  scheduleNotificationAsync(request: {
    content: {
      title: string;
      body: string;
      data?: Record<string, unknown>;
      sound?: boolean | "default";
    };
    trigger: null;
  }): Promise<string>;
  AndroidImportance?: { HIGH?: number; MAX?: number; DEFAULT?: number };
  AndroidNotificationVisibility?: { PUBLIC?: number };
}

export function createExpoNotificationsClient(notifications: ExpoNotificationsLike): NotificationClient {
  const mapStatus = (status: string): PermissionLevel => {
    if (status === "granted" || status === "denied") {
      return status;
    }
    return "undetermined";
  };
  return {
    async getPermission() {
      return mapStatus((await notifications.getPermissionsAsync()).status);
    },
    async requestPermission() {
      return mapStatus((await notifications.requestPermissionsAsync()).status);
    },
    async ensureGameplayChannel() {
      if (!notifications.setNotificationChannelAsync) {
        return;
      }
      await notifications.setNotificationChannelAsync(GAMEPLAY_CHANNEL_ID, {
        name: "HUNT gameplay",
        importance: notifications.AndroidImportance?.HIGH ?? notifications.AndroidImportance?.MAX ?? 4,
        lockscreenVisibility: notifications.AndroidNotificationVisibility?.PUBLIC ?? 1,
        vibrationPattern: [0, 250, 250, 250],
        sound: "default",
        enableVibrate: true,
        showBadge: false,
        bypassDnd: false,
      });
    },
    async present(alert: GameplayAlert) {
      await notifications.scheduleNotificationAsync({
        content: {
          title: alert.title,
          body: alert.body,
          data: alert.data ?? { kind: alert.kind },
          sound: alert.severity === "info" ? false : "default",
        },
        trigger: null,
      });
    },
  };
}

export interface GeolocationPositionLike {
  coords: RawLocationFix["coords"];
  timestamp: number;
}

export interface GeolocationLike {
  watchPosition(
    success: (position: GeolocationPositionLike) => void,
    error?: (error: { code: number; message: string }) => void,
    options?: { enableHighAccuracy?: boolean; maximumAge?: number; timeout?: number },
  ): number;
  clearWatch(id: number): void;
  getCurrentPosition?: (
    success: (position: GeolocationPositionLike) => void,
    error?: (error: { code: number; message: string }) => void,
    options?: { enableHighAccuracy?: boolean; maximumAge?: number; timeout?: number },
  ) => void;
}

export function createBrowserGeolocation(geolocation: GeolocationLike): BrowserGeolocationClient {
  return {
    watchPosition(onFix, onError, options) {
      const id = geolocation.watchPosition(
        (position) => {
          onFix({
            coords: position.coords,
            timestamp: position.timestamp,
            mocked: false,
          });
        },
        (error) => onError({ code: error.code, message: error.message }),
        options,
      );
      const timer =
        typeof geolocation.getCurrentPosition === "function"
          ? setInterval(() => {
              geolocation.getCurrentPosition?.(
                (position) => {
                  onFix({
                    coords: position.coords,
                    timestamp: position.timestamp,
                    mocked: false,
                  });
                },
                () => undefined,
                options,
              );
            }, 4000)
          : null;
      return {
        stop() {
          if (timer) clearInterval(timer);
          geolocation.clearWatch(id);
        },
      };
    },
  };
}

export function createFetchTransport(fetchImpl: typeof fetch = globalThis.fetch): LocationTransport {
  return {
    async submit(request): Promise<LocationSubmitResult> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), request.timeoutMs);
      try {
        const headers: Record<string, string> = {
          "content-type": "application/json",
          accept: "application/json",
          authorization: `${request.tokenType} ${request.accessToken}`,
          "idempotency-key": request.submissionId,
        };
        if (request.extraHeaders) {
          for (const [key, value] of Object.entries(request.extraHeaders)) {
            if (key.toLowerCase() === "authorization") {
              continue;
            }
            headers[key.toLowerCase()] = value;
          }
        }
        const response = await fetchImpl(request.url, {
          method: "POST",
          headers,
          body: JSON.stringify(request.body),
          signal: controller.signal,
          redirect: "error",
        });
        const text = await response.text().then((value) => value.slice(0, 4096)).catch(() => "");
        const interpreted = interpretHttpResult(response.status, text);
        return { status: response.status, ...interpreted };
      } catch {
        return { ok: false, status: 0, retryable: true };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function createHttpTokenRefresher(
  fetchImpl: typeof fetch = globalThis.fetch,
  now: () => number = Date.now,
): TokenRefresher {
  return {
    async refresh(session, endpoint) {
      if (!endpoint.refreshUrl) {
        throw new LocationError("session-invalid", "No refresh URL is configured for this session.");
      }
      if (!session.refreshToken) {
        throw new LocationError("session-invalid", "The session has no refresh token.");
      }
      const response = await fetchImpl(endpoint.refreshUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(endpoint.refreshHeaders ?? {}),
        },
        body: JSON.stringify({ refresh_token: session.refreshToken }),
        redirect: "error",
      });
      const text = await response.text();
      if (!response.ok) {
        throw new LocationError("session-invalid", "The session could not be refreshed.");
      }
      return parseTokenRefreshPayload(JSON.parse(text) as unknown, session, now());
    },
  };
}

export function createHttpLeaseRenewer(fetchImpl: typeof fetch = globalThis.fetch): LeaseRenewer {
  return {
    async renew(input): Promise<TrackingLease> {
      if (!input.endpoint.renewUrl) {
        throw new LocationError("lease-invalid", "No lease renewal URL is configured.");
      }
      const response = await fetchImpl(input.endpoint.renewUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          authorization: `${input.session.tokenType ?? "Bearer"} ${input.session.accessToken}`,
          ...(input.endpoint.renewHeaders ?? {}),
        },
        body: JSON.stringify({
          leaseId: input.lease.leaseId,
          gameId: input.lease.gameId,
          playerId: input.lease.playerId,
          leaseToken: input.lease.leaseToken,
        }),
        redirect: "error",
      });
      const text = await response.text();
      if (response.status === 410 || bodyIndicatesLeaseExpiry(text)) {
        throw new LocationError("lease-expired", "The game rejected the location lease.");
      }
      if (!response.ok) {
        throw new LocationError("lease-invalid", "The location lease could not be renewed.");
      }
      const lease = parseLease(JSON.parse(text) as unknown);
      if (!lease) {
        throw new LocationError("lease-invalid", "The lease renewal response was not a lease.");
      }
      return lease;
    },
  };
}
