import type { ErrorCode } from "./errors";
import { isManhuntError } from "./errors";
import { generateRoute, haversineMeters, type RouteSample } from "./gps";
import { now, passTime, recordAuthFailure, rosterFromConfig, type ClientSpec, type ScenarioIO } from "./scenario-kit";
import type { AuthSession, GeoPoint, Membership, Room, Tag } from "./types";

const TAG_REJECTIONS: ErrorCode[] = [
  "out_of_range",
  "conflict",
  "stale_gps",
  "invalid_state",
  "forbidden",
  "not_found",
];

export class SimulatedClient {
  session?: AuthSession;
  membership?: Membership;
  readonly route: RouteSample[];
  private key = 0;

  readonly spec: ClientSpec;
  private readonly io: ScenarioIO;

  constructor(spec: ClientSpec, io: ScenarioIO, route: RouteSample[]) {
    this.spec = spec;
    this.io = io;
    this.route = route;
  }

  nextKey(): string {
    this.key += 1;
    return `${this.spec.clientId}-${this.key}`;
  }

  async authenticate(expected: ErrorCode[] = []): Promise<boolean> {
    const injected = this.io.config.auth.injectedFailures.some((item) => item.clientId === this.spec.clientId);
    const codes = injected ? [this.injectedCode()] : expected;
    try {
      this.session = await this.io.backend.authenticate(
        {
          clientId: this.spec.clientId,
          displayName: this.spec.displayName,
          networkAddress: this.io.config.sharedNetwork,
          mode: this.io.config.auth.mode,
        },
        codes,
      );
      return true;
    } catch (error) {
      recordAuthFailure(this.io, this.spec.clientId, error);
      return false;
    }
  }

  async join(code: string): Promise<void> {
    this.membership = await this.io.backend.joinRoom(this.token(), {
      code,
      requestedRole: this.spec.role,
    });
  }

  async publish(point: GeoPoint, recordedAt = now(this.io)): Promise<void> {
    const roomId = this.roomId();
    await this.io.backend.publishLocation(this.token(), {
      roomId,
      point,
      recordedAt,
      accuracyMeters: 5,
    });
  }

  async heartbeat(): Promise<void> {
    await this.io.backend.heartbeat(this.token(), { roomId: this.roomId() });
  }

  async reveal(): Promise<void> {
    await this.io.backend.triggerReveal(this.token(), { roomId: this.roomId() });
  }

  async requestTag(targetUserId: string, expected: ErrorCode[] = []): Promise<Tag> {
    return this.io.backend.requestTag(
      this.token(),
      {
        roomId: this.roomId(),
        targetUserId,
        idempotencyKey: this.nextKey(),
      },
      expected,
    );
  }

  async confirm(tagId: string): Promise<Tag> {
    return this.io.backend.confirmTag(this.token(), { roomId: this.roomId(), tagId });
  }

  async dispute(tagId: string): Promise<Tag> {
    return this.io.backend.disputeTag(this.token(), { roomId: this.roomId(), tagId });
  }

  async disconnect(): Promise<Membership> {
    this.membership = await this.io.backend.disconnect(this.token(), { roomId: this.roomId() });
    return this.membership;
  }

  async reconnect(): Promise<Membership> {
    this.membership = await this.io.backend.reconnect(this.token(), { roomId: this.roomId() });
    return this.membership;
  }

  async pause() {
    return this.io.backend.pauseForSafety(this.token(), { roomId: this.roomId() });
  }

  async resume() {
    return this.io.backend.resume(this.token(), { roomId: this.roomId() });
  }

  async snapshot() {
    return this.io.backend.getSnapshot(this.token(), this.roomId());
  }

  async act(elapsedMs: number, behavior: "move" | "move-and-tag", roomId: string): Promise<void> {
    if (!this.session) return;
    const index = Math.min(this.route.length - 1, Math.floor(elapsedMs / this.io.config.tickMs));
    const sample = this.route[index];
    if (!sample) return;
    const { intervals } = this.io.config;
    if (elapsedMs % intervals.locationPublishMs === 0) {
      await this.io.backend.publishLocation(this.token(), {
        roomId,
        point: sample.point,
        recordedAt: now(this.io),
        accuracyMeters: sample.accuracyMeters,
      });
    }
    if (elapsedMs % intervals.heartbeatMs === 0) {
      await this.io.backend.heartbeat(this.token(), { roomId });
    }
    if (
      this.spec.role === "hunter" &&
      this.spec.clientId === "hunter-1" &&
      elapsedMs > 0 &&
      elapsedMs % intervals.revealEveryMs === 0
    ) {
      await this.io.backend.triggerReveal(this.token(), { roomId });
    }
    if (behavior === "move-and-tag" && this.spec.role === "hunter" && elapsedMs % intervals.tagAttemptMs === 0) {
      await this.tagIfClose(roomId);
    }
  }

  private async tagIfClose(roomId: string): Promise<void> {
    const session = this.token();
    const visible = await this.io.backend.visibleLocations(session, roomId);
    const self = visible.find((sample) => sample.userId === session.userId);
    if (!self) return;
    for (const sample of visible) {
      if (sample.visibility !== "reveal" && sample.visibility !== "jailed") continue;
      if (haversineMeters(self.point, sample.point) > this.io.config.rules.tagRadiusMeters) continue;
      try {
        await this.requestTag(sample.userId, TAG_REJECTIONS);
      } catch (error) {
        if (isManhuntError(error) && TAG_REJECTIONS.includes(error.code)) continue;
        throw error;
      }
    }
  }

  private token(): AuthSession {
    if (!this.session) throw new Error(`${this.spec.clientId} is not authenticated`);
    return this.session;
  }

  private roomId(): string {
    if (!this.membership) throw new Error(`${this.spec.clientId} has not joined`);
    return this.membership.roomId;
  }

  private injectedCode(): ErrorCode {
    return (
      this.io.config.auth.injectedFailures.find((item) => item.clientId === this.spec.clientId)?.code ??
      "unauthenticated"
    );
  }
}

export class ConcurrentSimulator {
  readonly clients: SimulatedClient[];
  room?: Room;
  private readonly io: ScenarioIO;

  constructor(io: ScenarioIO) {
    this.io = io;
    const specs = rosterFromConfig(io.config);
    this.clients = specs.map((spec, index) => {
      const speed = spec.role === "hunter" ? io.config.speeds.hunterMps : io.config.speeds.runnerMps;
      const route = generateRoute({
        seed: io.config.seed + index * 997,
        durationMs: io.config.ticks * io.config.tickMs,
        tickMs: io.config.tickMs,
        speedMps: speed,
        area: io.config.area,
      });
      return new SimulatedClient(spec, io, route);
    });
  }

  host(): SimulatedClient {
    const host = this.clients[0];
    if (!host) throw new Error("simulator has no clients");
    return host;
  }

  hunters(): SimulatedClient[] {
    return this.clients.filter((client) => client.spec.role === "hunter");
  }

  runners(): SimulatedClient[] {
    return this.clients.filter((client) => client.spec.role === "runner");
  }

  async authenticateAll(): Promise<void> {
    await runAll(
      this.clients.map((client) => () => client.authenticate()),
      this.io.config.intervals.authStaggerMs,
      (ms) => passTime(this.io, ms),
    );
  }

  async openRoom(): Promise<Room> {
    const host = this.host();
    if (!host.session) throw new Error("host is not authenticated");
    this.room = await this.io.backend.createRoom(host.session, {
      caps: { hunters: this.io.config.hunters, runners: this.io.config.runners },
      rules: this.io.config.rules,
    });
    return this.room;
  }

  /** Starts every join before awaiting, unless joinStaggerMs is positive. */
  async joinAll(): Promise<PromiseSettledResult<void>[]> {
    if (!this.room) throw new Error("room has not been created");
    const code = this.room.code;
    const starters = this.clients.filter((client) => client.session).map((client) => () => client.join(code));
    if (this.io.config.intervals.joinStaggerMs > 0) {
      const settled: PromiseSettledResult<void>[] = [];
      for (let index = 0; index < starters.length; index += 1) {
        const starter = starters[index];
        if (!starter) continue;
        try {
          await starter();
          settled.push({ status: "fulfilled", value: undefined });
        } catch (reason) {
          settled.push({ status: "rejected", reason });
        }
        if (index < starters.length - 1) await passTime(this.io, this.io.config.intervals.joinStaggerMs);
      }
      return settled;
    }
    return Promise.allSettled(starters.map((start) => start()));
  }

  async runTicks(behavior: "move" | "move-and-tag"): Promise<void> {
    if (!this.room) throw new Error("room has not been created");
    const roomId = this.room.id;
    const tickMs = this.io.config.tickMs;
    for (let tick = 0; tick < this.io.config.ticks; tick += 1) {
      const elapsed = tick * tickMs;
      await Promise.all(this.clients.map((client) => client.act(elapsed, behavior, roomId)));
      await passTime(this.io, tickMs);
    }
  }
}

async function runAll(
  tasks: (() => Promise<unknown>)[],
  staggerMs: number,
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  if (staggerMs <= 0) {
    await Promise.all(tasks.map((task) => task()));
    return;
  }
  for (let index = 0; index < tasks.length; index += 1) {
    const task = tasks[index];
    if (!task) continue;
    await task();
    if (index < tasks.length - 1) await wait(staggerMs);
  }
}
