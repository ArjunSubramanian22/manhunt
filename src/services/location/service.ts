import { createGameplayAlert, shouldSendAlert, systemAlert } from "./alerts";
import { validateSample } from "./accuracy";
import { buildNativeTaskOptions, buildWebWatchOptions, cursorFromUpload, decideTransmit } from "./battery";
import { BACKGROUND_LOCATION_TASK } from "./constants";
import { assertHttpsEndpoint, assertNoServiceRole, sanitizeHeaders } from "./endpoints";
import { LocationError } from "./errors";
import { normalizeFix } from "./geo";
import { assertValidLease, isLeaseActive, leaseNeedsRenewal, samePlayerLease } from "./lease";
import { emptyRuntime, TrackingRepository, type PersistedRuntime } from "./persistence";
import { acquireLocationPermissions, permissionErrorMessage, readLocationPermissions } from "./permissions";
import { assertSession, buildSubmitBody, submitWithRetries, type SubmitDependencies } from "./submit";
import { installBackgroundLocationTask } from "./task";
import type { ExpoTaskManagerLike } from "./adapters";
import type {
  AuthSession,
  BatteryOptimizationClient,
  BrowserGeolocationClient,
  EndpointConfig,
  GameplayAlert,
  KeyValueStore,
  LeaseRenewer,
  LocationLogger,
  LocationTransport,
  NativeLocationClient,
  NotificationClient,
  PermissionSnapshot,
  PlatformName,
  QueuedFix,
  RawLocationFix,
  StartTrackingInput,
  SubmitOutcome,
  TokenRefresher,
  TrackingLease,
  TrackingMode,
  TrackingPolicy,
  TrackingStatus,
  TrackingStopReason,
  ValidatedSample,
  WakeLockController,
  WakeLockState,
} from "./types";

export interface LocationServiceDeps {
  platform: PlatformName;
  policy: TrackingPolicy;
  secretStore: KeyValueStore;
  stateStore: KeyValueStore;
  transport: LocationTransport;
  tokenRefresher?: TokenRefresher;
  leaseRenewer?: LeaseRenewer;
  allowLeaseRenewalWithoutUrl: boolean;
  nativeLocation?: NativeLocationClient;
  taskManager?: ExpoTaskManagerLike;
  notifications?: NotificationClient;
  geolocation?: BrowserGeolocationClient;
  wakeLock?: WakeLockController;
  batteryOptimization?: BatteryOptimizationClient;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  logger: LocationLogger;
  createSubmissionId: () => string;
  statePersistence: "memory" | "persistent";
}

export class LocationTrackingService {
  private readonly repo: TrackingRepository;
  private chain: Promise<void> = Promise.resolve();
  private listeners = new Set<(status: TrackingStatus) => void>();
  private cached: TrackingStatus | null = null;
  private cancelRequested = false;
  private webWatch: { stop(): void } | null = null;
  private nativeWatch: { remove(): void } | null = null;
  private recentRejections: TrackingStatus["recentRejections"] = [];

  private readonly deps: LocationServiceDeps;

  constructor(deps: LocationServiceDeps) {
    this.deps = deps;
    this.repo = new TrackingRepository(deps.secretStore, deps.stateStore);
  }

  subscribe(listener: (status: TrackingStatus) => void): () => void {
    this.listeners.add(listener);
    if (this.cached) {
      listener(this.cached);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(input: StartTrackingInput): Promise<TrackingStatus> {
    this.cancelRequested = false;
    return this.enqueueWork(async () => {
      await this.startUnlocked(input);
      return this.publish();
    });
  }

  stop(reason: TrackingStopReason): Promise<TrackingStatus> {
    this.cancelRequested = true;
    return this.enqueueWork(async () => {
      await this.stopUnlocked(reason);
      this.cancelRequested = false;
      return this.publish();
    });
  }

  updateLease(lease: TrackingLease): Promise<TrackingStatus> {
    return this.enqueueWork(async () => {
      const current = await this.repo.loadLease();
      if (!current || !samePlayerLease(current, lease)) {
        throw new LocationError("lease-invalid", "The replacement lease is for a different game or player.");
      }
      assertValidLease(lease, this.deps.now());
      await this.repo.saveLease(lease, this.deps.policy.secureValueMaxBytes);
      const runtime = await this.repo.loadRuntime();
      await this.repo.saveRuntime({ ...runtime, leaseExpiresAtMs: lease.expiresAtMs });
      return this.publish();
    });
  }

  updateSession(session: AuthSession): Promise<TrackingStatus> {
    return this.enqueueWork(async () => {
      assertSession(session);
      await this.repo.saveSession(session, this.deps.policy.secureValueMaxBytes);
      return this.publish();
    });
  }

  ingestFixes(fixes: RawLocationFix[], origin: "task" | "watch" | "web"): Promise<void> {
    return this.enqueueWork(async () => {
      await this.ingestUnlocked(fixes, origin);
      await this.publish();
    });
  }

  noteTaskError(message: string): Promise<void> {
    return this.enqueueWork(async () => {
      const runtime = await this.repo.loadRuntime();
      await this.repo.saveRuntime({ ...runtime, lastError: message });
      await this.presentAlert(systemAlert("tracking-interrupted"));
      await this.publish();
    });
  }

  reconcileOnLaunch(): Promise<TrackingStatus> {
    return this.enqueueWork(async () => {
      await this.reconcileUnlocked();
      return this.publish();
    });
  }

  flushQueue(): Promise<TrackingStatus> {
    return this.enqueueWork(async () => {
      await this.flushIfTracking();
      return this.publish();
    });
  }

  presentGameplayAlert(alert: GameplayAlert): Promise<boolean> {
    const created = createGameplayAlert(alert);
    return this.enqueueWork(() => this.presentAlert(created));
  }

  checkPermissions(): Promise<PermissionSnapshot> {
    return this.enqueueWork(() => this.permissions(false));
  }

  requestPermissions(mode?: TrackingMode): Promise<PermissionSnapshot> {
    return this.enqueueWork(() => this.permissions(true, mode));
  }

  getStatus(): Promise<TrackingStatus> {
    return this.enqueueWork(() => this.publish());
  }

  private async startUnlocked(input: StartTrackingInput): Promise<void> {
    const mode = input.mode ?? (this.deps.platform === "web" ? "foreground" : "background");
    const endpoint = this.prepareEndpoint(input.endpoint);
    assertSession(input.session);
    assertValidLease(input.lease, this.deps.now());

    const currentLease = await this.repo.loadLease();
    const runtime = await this.repo.loadRuntime();
    if (runtime.desired && currentLease && samePlayerLease(currentLease, input.lease) && runtime.phase === "tracking") {
      await this.repo.saveSession(input.session, this.deps.policy.secureValueMaxBytes);
      await this.repo.saveLease(input.lease, this.deps.policy.secureValueMaxBytes);
      await this.repo.saveEndpoint(endpoint, this.deps.policy.secureValueMaxBytes);
      await this.repo.saveRuntime({ ...runtime, leaseExpiresAtMs: input.lease.expiresAtMs, mode });
      await this.ensureHardware(mode);
      return;
    }
    if (runtime.desired) {
      await this.stopUnlocked("replaced");
    }

    await this.repo.saveSession(input.session, this.deps.policy.secureValueMaxBytes);
    await this.repo.saveLease(input.lease, this.deps.policy.secureValueMaxBytes);
    await this.repo.saveEndpoint(endpoint, this.deps.policy.secureValueMaxBytes);
    await this.repo.saveCursor(null);
    await this.repo.saveQueue([], this.deps.policy.queueLimit);
    await this.repo.saveRuntime({
      ...emptyRuntime(),
      desired: true,
      mode,
      phase: "starting",
      startedAtMs: this.deps.now(),
      gameId: input.lease.gameId,
      playerId: input.lease.playerId,
      leaseExpiresAtMs: input.lease.expiresAtMs,
    });

    try {
      await this.ensureHardware(mode);
      await this.noteBatteryRisk();
      await this.prepareNotifications();
      const hardware = await this.repo.loadRuntime();
      await this.repo.saveRuntime({ ...hardware, phase: "tracking", desired: true, stopReason: null, lastError: null });
      this.deps.logger({
        name: "tracking-started",
        detail: { platform: this.deps.platform, mode, gameId: input.lease.gameId },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Location updates could not be started.";
      const current = await this.repo.loadRuntime();
      await this.repo.saveRuntime({ ...current, lastError: message });
      await this.stopUnlocked("error");
      if (error instanceof LocationError) {
        throw error;
      }
      throw new LocationError("tracking-start-failed", message, "retry");
    }
  }

  private prepareEndpoint(endpoint: EndpointConfig): EndpointConfig {
    assertHttpsEndpoint(endpoint.submitUrl, "submitUrl");
    if (endpoint.refreshUrl) {
      assertHttpsEndpoint(endpoint.refreshUrl, "refreshUrl");
    }
    if (endpoint.renewUrl) {
      assertHttpsEndpoint(endpoint.renewUrl, "renewUrl");
    }
    const prepared: EndpointConfig = {
      ...endpoint,
      extraHeaders: sanitizeHeaders(endpoint.extraHeaders),
      refreshHeaders: sanitizeHeaders(endpoint.refreshHeaders),
      renewHeaders: sanitizeHeaders(endpoint.renewHeaders),
    };
    assertNoServiceRole(prepared);
    return prepared;
  }

  private async ensureHardware(mode: TrackingMode): Promise<void> {
    if (this.deps.platform === "web") {
      await this.ensureWebHardware();
      return;
    }
    if (!this.deps.nativeLocation) {
      throw new LocationError(
        "not-configured",
        "Native location is not configured. Pass the expo-location module to createHuntLocation.",
      );
    }
    const requireBackground = mode !== "foreground";
    const snapshot = await acquireLocationPermissions(this.deps.nativeLocation, this.deps.platform, {
      requireBackground,
      requirePrecise: this.deps.policy.requirePrecise,
    });
    if (!snapshot.gameplayReady) {
      throw permissionFailure(snapshot, this.deps.platform);
    }
    const runtime = await this.repo.loadRuntime();
    await this.repo.saveRuntime({
      ...runtime,
      preciseLocation: snapshot.precise,
      backgroundEnabled: requireBackground && snapshot.canTrackInBackground,
    });
    if (requireBackground) {
      if (this.deps.taskManager) {
        installBackgroundLocationTask(this.deps.taskManager);
      }
      const started = await this.deps.nativeLocation.hasStartedUpdates(BACKGROUND_LOCATION_TASK);
      if (!started) {
        await this.deps.nativeLocation.startUpdates(BACKGROUND_LOCATION_TASK, buildNativeTaskOptions());
      }
      return;
    }
    if (this.nativeWatch) {
      return;
    }
    const options = buildNativeTaskOptions();
    this.nativeWatch = await this.deps.nativeLocation.watchPosition(
      {
        accuracy: options.accuracy,
        timeInterval: options.timeInterval,
        distanceInterval: options.distanceInterval,
      },
      (fix) => {
        queueMicrotask(() => {
          void this.ingestFixes([fix], "watch");
        });
      },
      (error) => {
        queueMicrotask(() => {
          void this.enqueueWork(() => this.handleWatchError(error));
        });
      },
    );
  }

  private async ensureWebHardware(): Promise<void> {
    if (!this.deps.geolocation) {
      throw new LocationError(
        "web-geolocation-unavailable",
        "This browser has no geolocation. Use the iOS or Android app for locked-screen tracking.",
      );
    }
    const wakeLock = await this.acquireWakeLock();
    const runtime = await this.repo.loadRuntime();
    await this.repo.saveRuntime({
      ...runtime,
      wakeLock,
      backgroundEnabled: false,
      preciseLocation: null,
    });
    if (this.webWatch) {
      return;
    }
    this.webWatch = this.deps.geolocation.watchPosition(
      (fix) => {
        queueMicrotask(() => {
          void this.ingestFixes([fix], "web");
        });
      },
      (error) => {
        queueMicrotask(() => {
          void this.enqueueWork(() => this.handleWatchError(error));
        });
      },
      buildWebWatchOptions(),
    );
  }

  private async acquireWakeLock(): Promise<WakeLockState> {
    if (!this.deps.wakeLock) {
      return "unsupported";
    }
    return this.deps.wakeLock.acquire();
  }

  private async handleWatchError(error: { code: number; message: string }): Promise<void> {
    if (error.code === 1) {
      await this.stopUnlocked("permission-revoked");
      return;
    }
    const runtime = await this.repo.loadRuntime();
    await this.repo.saveRuntime({ ...runtime, lastError: error.message });
    await this.presentAlert(systemAlert("tracking-interrupted"));
  }

  private async noteBatteryRisk(): Promise<void> {
    if (!this.deps.batteryOptimization || this.deps.platform === "web") {
      return;
    }
    const battery = await this.deps.batteryOptimization.getState().catch(() => "unknown" as const);
    const runtime = await this.repo.loadRuntime();
    await this.repo.saveRuntime({ ...runtime, batteryOptimization: battery });
    if (battery === "restricted") {
      await this.presentAlert(systemAlert("battery-optimization-risk"));
    }
  }

  private async prepareNotifications(): Promise<void> {
    if (!this.deps.notifications || this.deps.platform === "web") {
      return;
    }
    try {
      await this.deps.notifications.ensureGameplayChannel();
      const current = await this.deps.notifications.getPermission();
      if (current !== "granted") {
        await this.deps.notifications.requestPermission();
      }
    } catch (error) {
      this.deps.logger({
        name: "notification-setup-failed",
        detail: { message: error instanceof Error ? error.message : "unknown" },
      });
    }
  }

  private async ingestUnlocked(fixes: RawLocationFix[], origin: "task" | "watch" | "web"): Promise<void> {
    if (this.cancelRequested) {
      return;
    }
    const runtime = await this.repo.loadRuntime();
    if (!runtime.desired) {
      return;
    }
    const lease = await this.ensureFreshLease();
    if (!lease) {
      return;
    }
    const session = await this.repo.loadSession();
    const endpoint = await this.repo.loadEndpoint();
    if (!session || !endpoint) {
      await this.stopUnlocked("session-expired");
      return;
    }

    const source = origin === "web" ? "browser" : "gps";
    const now = this.deps.now();
    const ordered = fixes
      .map((fix) => normalizeFix(fix, source))
      .sort((left, right) => left.recordedAtMs - right.recordedAtMs);
    let cursor = await this.repo.loadCursor();
    let queue = await this.repo.loadQueue();
    let currentSession = session;
    const flushed = await this.drainQueue(queue, lease, currentSession, endpoint, now);
    queue = flushed.queue;
    currentSession = flushed.session;
    if (flushed.stopped) {
      return;
    }
    let networkDown = flushed.networkDown;
    let submittedAt = runtime.lastSubmittedAtMs;
    let lastAccuracy = runtime.lastAccuracyMeters;
    let accepted = 0;

    for (const sample of ordered) {
      if (this.cancelRequested) {
        break;
      }
      const validated = validateSample(sample, this.deps.now(), this.deps.policy);
      if (!validated.accepted) {
        this.rememberRejection(validated.rejectReason ?? "stale");
        if (validated.rejectReason === "mocked") {
          await this.presentAlert(systemAlert("mocked-location-rejected"));
        }
        continue;
      }
      accepted += 1;
      const decision = decideTransmit(validated, cursor, this.deps.policy, this.deps.now());
      if (!decision.transmit) {
        continue;
      }
      const liveLease = await this.repo.loadLease();
      if (!liveLease || !isLeaseActive(liveLease, this.deps.now())) {
        await this.stopUnlocked("lease-expired");
        return;
      }
      const submissionId = this.deps.createSubmissionId();
      if (networkDown) {
        queue = await this.enqueueFix(queue, validated, decision.heartbeat, submissionId);
        cursor = cursorFromUpload(validated, this.deps.now());
        continue;
      }
      const sent = await this.sendSample({
        sample: validated,
        heartbeat: decision.heartbeat,
        submissionId,
        lease: liveLease,
        session: currentSession,
        endpoint,
      });
      currentSession = sent.session;
      if (sent.outcome === "submitted") {
        cursor = cursorFromUpload(validated, this.deps.now());
        submittedAt = this.deps.now();
        lastAccuracy = validated.accuracyMeters;
        continue;
      }
      if (sent.outcome === "retry-exhausted") {
        queue = await this.enqueueFix(queue, validated, decision.heartbeat, submissionId);
        cursor = cursorFromUpload(validated, this.deps.now());
        networkDown = true;
        continue;
      }
      if (sent.outcome === "unauthorized") {
        await this.stopUnlocked("session-expired");
        return;
      }
      if (sent.outcome === "lease-expired") {
        await this.stopUnlocked("lease-expired");
        return;
      }
      this.deps.logger({
        name: "submit-rejected",
        detail: { status: sent.result?.status ?? 0 },
      });
    }

    await this.repo.saveCursor(cursor);
    await this.repo.saveQueue(queue, this.deps.policy.queueLimit);
    const latest = await this.repo.loadRuntime();
    if (!latest.desired) {
      return;
    }
    await this.repo.saveRuntime({
      ...latest,
      lastSubmittedAtMs: submittedAt,
      lastAccuracyMeters: lastAccuracy,
      phase: "tracking",
    });
    const anchor = submittedAt ?? latest.startedAtMs;
    if (accepted === 0 && fixes.length > 0 && anchor != null && now - anchor >= this.deps.policy.maxSampleAgeMs) {
      await this.presentAlert(systemAlert("location-stale"));
    }
  }

  private async flushIfTracking(): Promise<void> {
    const runtime = await this.repo.loadRuntime();
    if (!runtime.desired) {
      return;
    }
    const lease = await this.ensureFreshLease();
    const session = await this.repo.loadSession();
    const endpoint = await this.repo.loadEndpoint();
    if (!lease || !session || !endpoint) {
      return;
    }
    const queue = await this.repo.loadQueue();
    const drained = await this.drainQueue(queue, lease, session, endpoint, this.deps.now());
    if (!drained.stopped) {
      await this.repo.saveQueue(drained.queue, this.deps.policy.queueLimit);
      if (drained.session.accessToken !== session.accessToken) {
        await this.repo.saveSession(drained.session, this.deps.policy.secureValueMaxBytes);
      }
    }
  }

  private async drainQueue(
    queue: QueuedFix[],
    lease: TrackingLease,
    session: AuthSession,
    endpoint: EndpointConfig,
    nowMs: number,
  ): Promise<{ queue: QueuedFix[]; session: AuthSession; networkDown: boolean; stopped: boolean }> {
    const remaining: QueuedFix[] = [];
    let current = session;
    let networkDown = false;
    for (let index = 0; index < queue.length; index += 1) {
      const item = queue[index];
      if (this.cancelRequested) {
        return {
          queue: remaining.concat(queue.slice(index)),
          session: current,
          networkDown: true,
          stopped: false,
        };
      }
      const validated = validateSample(item.sample, nowMs, this.deps.policy);
      if (!validated.accepted) {
        this.rememberRejection(validated.rejectReason ?? "stale");
        continue;
      }
      if (networkDown) {
        remaining.push(item);
        continue;
      }
      const sent = await this.sendSample({
        sample: validated,
        heartbeat: item.heartbeat,
        submissionId: item.submissionId,
        lease,
        session: current,
        endpoint,
      });
      current = sent.session;
      if (sent.outcome === "submitted") {
        const runtime = await this.repo.loadRuntime();
        await this.repo.saveRuntime({
          ...runtime,
          lastSubmittedAtMs: this.deps.now(),
          lastAccuracyMeters: validated.accuracyMeters,
        });
        continue;
      }
      if (sent.outcome === "retry-exhausted") {
        networkDown = true;
        remaining.push(item);
        continue;
      }
      if (sent.outcome === "unauthorized") {
        await this.stopUnlocked("session-expired");
        return { queue: [], session: current, networkDown: false, stopped: true };
      }
      if (sent.outcome === "lease-expired") {
        await this.stopUnlocked("lease-expired");
        return { queue: [], session: current, networkDown: false, stopped: true };
      }
    }
    return { queue: remaining, session: current, networkDown, stopped: false };
  }

  private async sendSample(input: {
    sample: ValidatedSample;
    heartbeat: boolean;
    submissionId: string;
    lease: TrackingLease;
    session: AuthSession;
    endpoint: EndpointConfig;
  }): Promise<SubmitOutcome> {
    const body = buildSubmitBody({
      submissionId: input.submissionId,
      sample: input.sample,
      heartbeat: input.heartbeat,
      lease: input.lease,
      session: input.session,
      platform: this.deps.platform,
      nowMs: this.deps.now(),
    });
    const outcome = await submitWithRetries(
      { url: input.endpoint.submitUrl, body, submissionId: input.submissionId },
      input.session,
      input.endpoint,
      this.submitDeps(),
    );
    if (
      outcome.session.accessToken !== input.session.accessToken ||
      outcome.session.refreshToken !== input.session.refreshToken
    ) {
      await this.repo.saveSession(outcome.session, this.deps.policy.secureValueMaxBytes);
    }
    return outcome;
  }

  private submitDeps(): SubmitDependencies {
    return {
      transport: this.deps.transport,
      refresher: this.deps.tokenRefresher,
      policy: this.deps.policy.retry,
      tokenRefreshSkewMs: this.deps.policy.tokenRefreshSkewMs,
      now: this.deps.now,
      sleep: this.deps.sleep,
      random: this.deps.random,
    };
  }

  private async enqueueFix(
    queue: QueuedFix[],
    sample: ValidatedSample,
    heartbeat: boolean,
    submissionId: string,
  ): Promise<QueuedFix[]> {
    return this.repo.saveQueue(
      queue.concat({
        submissionId,
        sample,
        heartbeat,
        enqueuedAtMs: this.deps.now(),
      }),
      this.deps.policy.queueLimit,
    );
  }

  private async ensureFreshLease(): Promise<TrackingLease | null> {
    const lease = await this.repo.loadLease();
    if (!lease) {
      const runtime = await this.repo.loadRuntime();
      if (runtime.desired) {
        await this.stopUnlocked("lease-expired");
      }
      return null;
    }
    const endpoint = await this.repo.loadEndpoint();
    const shouldRenew = Boolean(
      leaseNeedsRenewal(lease, this.deps.now(), this.deps.policy.renewWithinMs) &&
        this.deps.leaseRenewer &&
        (this.deps.allowLeaseRenewalWithoutUrl || endpoint?.renewUrl),
    );
    if (!shouldRenew) {
      if (!isLeaseActive(lease, this.deps.now())) {
        await this.stopUnlocked("lease-expired");
        return null;
      }
      return lease;
    }
    const session = await this.repo.loadSession();
    if (!session || !endpoint || !this.deps.leaseRenewer) {
      if (!isLeaseActive(lease, this.deps.now())) {
        await this.stopUnlocked("session-expired");
        return null;
      }
      return lease;
    }
    try {
      const renewed = await this.deps.leaseRenewer.renew({ session, lease, endpoint });
      if (!samePlayerLease(lease, renewed)) {
        await this.stopUnlocked("lease-expired");
        return null;
      }
      assertValidLease(renewed, this.deps.now());
      await this.repo.saveLease(renewed, this.deps.policy.secureValueMaxBytes);
      const runtime = await this.repo.loadRuntime();
      await this.repo.saveRuntime({ ...runtime, leaseExpiresAtMs: renewed.expiresAtMs });
      return renewed;
    } catch (error) {
      this.deps.logger({
        name: "lease-renew-failed",
        detail: { message: error instanceof Error ? error.message : "unknown" },
      });
      if (!isLeaseActive(lease, this.deps.now())) {
        await this.stopUnlocked("lease-expired");
        return null;
      }
      return lease;
    }
  }

  private async reconcileUnlocked(): Promise<void> {
    const runtime = await this.repo.loadRuntime();
    if (!runtime.desired) {
      await this.stopHardware();
      return;
    }
    const lease = await this.ensureFreshLease();
    if (!lease) {
      return;
    }
    if (this.deps.platform === "web") {
      const current = await this.repo.loadRuntime();
      await this.repo.saveRuntime({
        ...current,
        warning: "Browser tracking does not resume while the tab is closed. Rejoin the game with this tab visible.",
      });
      return;
    }
    if (!this.deps.nativeLocation) {
      return;
    }
    const snapshot = await readLocationPermissions(this.deps.nativeLocation, this.deps.platform, {
      requireBackground: runtime.mode !== "foreground",
      requirePrecise: this.deps.policy.requirePrecise,
    });
    if (!snapshot.gameplayReady) {
      await this.stopHardware();
      const current = await this.repo.loadRuntime();
      await this.repo.saveRuntime({
        ...current,
        phase: "error",
        preciseLocation: snapshot.precise,
        lastError: permissionErrorMessage(snapshot, this.deps.platform),
      });
      await this.presentAlert(systemAlert("permission-revoked"));
      return;
    }
    const started = await this.deps.nativeLocation.hasStartedUpdates(BACKGROUND_LOCATION_TASK);
    if (runtime.mode !== "foreground" && !started) {
      if (this.deps.taskManager) {
        installBackgroundLocationTask(this.deps.taskManager);
      }
      await this.deps.nativeLocation.startUpdates(BACKGROUND_LOCATION_TASK, buildNativeTaskOptions());
    }
    const anchor = runtime.lastSubmittedAtMs ?? runtime.startedAtMs;
    if (anchor != null && this.deps.now() - anchor >= this.deps.policy.maxSampleAgeMs) {
      await this.presentAlert(systemAlert("location-stale"));
    }
    const current = await this.repo.loadRuntime();
    await this.repo.saveRuntime({
      ...current,
      phase: "tracking",
      backgroundEnabled: runtime.mode !== "foreground",
      preciseLocation: snapshot.precise,
      stopReason: null,
    });
  }

  private async stopUnlocked(reason: TrackingStopReason): Promise<void> {
    const runtime = await this.repo.loadRuntime();
    await this.stopHardware();
    if (this.deps.wakeLock) {
      await this.deps.wakeLock.release().catch(() => undefined);
    }
    await this.repo.clearLease();
    await this.repo.clearQueue();
    await this.repo.clearEndpoint();
    await this.repo.saveCursor(null);
    if (reason === "sign-out" || reason === "session-expired") {
      await this.repo.clearSession();
    }
    await this.repo.saveRuntime({
      ...emptyRuntime(),
      phase: reason === "error" ? "error" : "stopped",
      stopReason: reason,
      gameId: runtime.gameId,
      playerId: runtime.playerId,
      wakeLock: "released",
      batteryOptimization: runtime.batteryOptimization,
      preciseLocation: runtime.preciseLocation,
      lastError: reason === "error" ? runtime.lastError : null,
    });
    if (reason === "lease-expired") {
      await this.presentAlert(systemAlert("lease-expired"));
    } else if (reason === "session-expired") {
      await this.presentAlert(systemAlert("session-expired"));
    } else if (reason === "permission-revoked") {
      await this.presentAlert(systemAlert("permission-revoked"));
    }
    this.deps.logger({ name: "tracking-stopped", detail: { reason } });
  }

  private async stopHardware(): Promise<void> {
    if (this.webWatch) {
      this.webWatch.stop();
      this.webWatch = null;
    }
    if (this.nativeWatch) {
      this.nativeWatch.remove();
      this.nativeWatch = null;
    }
    if (!this.deps.nativeLocation) {
      return;
    }
    try {
      const started = await this.deps.nativeLocation.hasStartedUpdates(BACKGROUND_LOCATION_TASK);
      if (started) {
        await this.deps.nativeLocation.stopUpdates(BACKGROUND_LOCATION_TASK);
      }
    } catch (error) {
      this.deps.logger({
        name: "stop-updates-failed",
        detail: { message: error instanceof Error ? error.message : "unknown" },
      });
    }
  }

  private async permissions(request: boolean, mode?: TrackingMode): Promise<PermissionSnapshot> {
    if (this.deps.platform === "web") {
      const available = Boolean(this.deps.geolocation);
      return {
        servicesEnabled: available,
        foreground: available ? "granted" : "denied",
        background: "denied",
        canAskAgainForeground: false,
        canAskAgainBackground: false,
        precise: null,
        canTrackInBackground: false,
        gameplayReady: available,
        blockedReason: available ? null : "services-disabled",
      };
    }
    if (!this.deps.nativeLocation) {
      throw new LocationError("not-configured", "Native location is not configured.");
    }
    const options = {
      requireBackground: (mode ?? "background") !== "foreground",
      requirePrecise: this.deps.policy.requirePrecise,
    };
    return request
      ? acquireLocationPermissions(this.deps.nativeLocation, this.deps.platform, options)
      : readLocationPermissions(this.deps.nativeLocation, this.deps.platform, options);
  }

  private async presentAlert(alert: GameplayAlert): Promise<boolean> {
    const log = await this.repo.loadAlertLog();
    const now = this.deps.now();
    if (!shouldSendAlert(log, alert.kind, now, this.deps.policy.alertCooldownMs)) {
      return false;
    }
    if (!this.deps.notifications) {
      this.deps.logger({ name: "alert-not-delivered", detail: { kind: alert.kind } });
      return false;
    }
    try {
      await this.deps.notifications.ensureGameplayChannel();
      await this.deps.notifications.present(alert);
      log[alert.kind] = now;
      await this.repo.saveAlertLog(log);
      return true;
    } catch (error) {
      this.deps.logger({
        name: "alert-failed",
        detail: { kind: alert.kind, message: error instanceof Error ? error.message : "unknown" },
      });
      return false;
    }
  }

  private rememberRejection(reason: TrackingStatus["recentRejections"][number]): void {
    this.recentRejections = this.recentRejections.concat(reason).slice(-10);
  }

  private async publish(): Promise<TrackingStatus> {
    const status = await this.statusSnapshot();
    this.cached = status;
    for (const listener of this.listeners) {
      listener(status);
    }
    return status;
  }

  private async statusSnapshot(): Promise<TrackingStatus> {
    const runtime = await this.repo.loadRuntime();
    const queue = await this.repo.loadQueue();
    return {
      phase: runtime.phase,
      platform: this.deps.platform,
      gameId: runtime.gameId,
      playerId: runtime.playerId,
      leaseExpiresAtMs: runtime.leaseExpiresAtMs,
      backgroundEnabled: runtime.backgroundEnabled,
      wakeLock: runtime.wakeLock,
      lastSubmittedAtMs: runtime.lastSubmittedAtMs,
      lastAccuracyMeters: runtime.lastAccuracyMeters,
      queuedCount: queue.length,
      stopReason: runtime.stopReason,
      batteryOptimization: runtime.batteryOptimization,
      preciseLocation: runtime.preciseLocation,
      statePersistence: this.deps.statePersistence,
      message: runtime.lastError,
      warning: this.warningFor(runtime),
      recentRejections: this.recentRejections.slice(),
    };
  }

  private warningFor(runtime: PersistedRuntime): string | null {
    const warnings: string[] = [];
    if (runtime.warning) {
      warnings.push(runtime.warning);
    }
    if (this.deps.platform !== "web" && this.deps.statePersistence === "memory") {
      warnings.push(
        "The retry queue is only in memory. Pass a persistent stateStore or failed uploads disappear when the process is killed.",
      );
    }
    if (runtime.batteryOptimization === "restricted") {
      warnings.push("Battery optimization may pause locked-screen updates.");
    }
    if (this.deps.platform === "web") {
      warnings.push("Browser tracking stops when the tab is hidden. Screen Wake Lock only keeps a visible tab awake.");
    }
    return warnings.length > 0 ? warnings.join(" ") : null;
  }

  private enqueueWork<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function permissionFailure(snapshot: PermissionSnapshot, platform: PlatformName): LocationError {
  const code =
    snapshot.blockedReason === "services-disabled"
      ? "services-disabled"
      : snapshot.blockedReason === "foreground-denied"
        ? "foreground-permission-denied"
        : snapshot.blockedReason === "reduced-accuracy"
          ? "reduced-accuracy"
          : "background-permission-denied";
  return new LocationError(code, permissionErrorMessage(snapshot, platform), "settings");
}
