import type { AdapterContext, ManhuntBackend } from "./adapter";
import type { Clock } from "./clock";
import { fail } from "./errors";
import { haversineMeters, mulberry32 } from "./gps";
import { KeyedMutex } from "./mutex";
import type {
  AssignRoleInput,
  GameRules,
  AuthSession,
  AuthenticateInput,
  CreateRoomInput,
  ExpireTimerInput,
  GameEvent,
  GameSnapshot,
  Jailbreak,
  JailbreakInput,
  JoinRoomInput,
  LocationSample,
  LocationVisibility,
  Membership,
  MemberSummary,
  PublishLocationInput,
  RematchInput,
  ResolveDisputeInput,
  Reveal,
  Role,
  Room,
  RoomScope,
  RosterCaps,
  StartGameInput,
  Tag,
  TagRef,
  TagRequestInput,
  Unsubscribe,
  Victory,
  Winner,
  VictoryReason,
} from "./types";

interface UserRec {
  id: string;
  clientId: string;
  displayName: string;
  accessToken: string;
  refreshToken: string;
  anonymous: boolean;
  networkAddress: string;
}

interface MemberRec {
  id: string;
  userId: string;
  clientId: string;
  displayName: string;
  role: Role;
  connection: "connected" | "disconnected";
  disconnectReason: "explicit" | "timeout" | null;
  jailed: boolean;
  lastSeenAt: number;
}

interface StoredLocation {
  userId: string;
  point: { lat: number; lng: number };
  recordedAt: number;
  accuracyMeters: number;
}

interface RevealRec {
  id: string;
  at: number;
  samples: StoredLocation[];
}

interface Listener {
  userId: string;
  fn: (event: GameEvent) => void;
}

interface RoomRec {
  id: string;
  code: string;
  hostUserId: string;
  phase: Room["phase"];
  round: number;
  caps: RosterCaps;
  rules: GameRules;
  members: Map<string, MemberRec>;
  locations: Map<string, StoredLocation>;
  reveals: RevealRec[];
  tags: Tag[];
  jailbreaks: Jailbreak[];
  pause: { byUserId: string; at: number } | null;
  endsAt: number | null;
  remainingMs: number;
  victory: Victory | null;
  listeners: Map<string, Listener>;
}

interface Delivery {
  room: RoomRec;
  event: GameEvent;
}

interface RoomCtx {
  user: UserRec;
  room: RoomRec;
  events: Delivery[];
}

interface TokenBucket {
  tokens: number;
  updatedAt: number;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Reference backend used until the real adapter is connected.
 * It encodes the contract: session tokens, visibility, atomic tags, frozen timers.
 */
export class MemoryBackend implements ManhuntBackend {
  readonly clockControl = "injected" as const;
  private readonly mutex = new KeyedMutex();
  private readonly random: () => number;
  private seq = 0;
  private readonly usersByAccess = new Map<string, UserRec>();
  private readonly usersByRefresh = new Map<string, UserRec>();
  private readonly rooms = new Map<string, RoomRec>();
  private readonly codes = new Map<string, string>();
  private readonly buckets = new Map<string, TokenBucket>();

  private readonly clock: Clock;
  private readonly ctx: AdapterContext;

  constructor(clock: Clock, ctx: AdapterContext) {
    this.clock = clock;
    this.ctx = ctx;
    this.random = mulberry32(ctx.config.seed);
  }

  async authenticate(input: AuthenticateInput): Promise<AuthSession> {
    return this.mutex.run(`auth:${input.networkAddress}`, () => this.authenticateSync(input));
  }

  async createRoom(session: AuthSession, input: CreateRoomInput): Promise<Room> {
    return this.mutex.run("create-room", () => {
      const user = this.requireSession(session);
      const rules = mergeRules(this.ctx.config.rules, input.rules);
      validateRules(rules);
      validateCaps(input.caps, rules);
      const room: RoomRec = {
        id: this.next("room"),
        code: this.nextCode(),
        hostUserId: user.id,
        phase: "lobby",
        round: 1,
        caps: { hunters: input.caps.hunters, runners: input.caps.runners },
        rules,
        members: new Map(),
        locations: new Map(),
        reveals: [],
        tags: [],
        jailbreaks: [],
        pause: null,
        endsAt: null,
        remainingMs: rules.durationMs,
        victory: null,
        listeners: new Map(),
      };
      this.rooms.set(room.id, room);
      this.codes.set(room.code, room.id);
      return toRoom(room);
    });
  }

  joinRoom(session: AuthSession, input: JoinRoomInput): Promise<Membership> {
    const roomId = this.codes.get(input.code);
    if (!roomId) {
      this.requireSession(session);
      fail("not_found", "room code not found");
    }
    return this.inRoom(session, roomId, ({ user, room, events }) => {
      if (input.requestedRole !== "hunter" && input.requestedRole !== "runner") {
        fail("invalid_argument", "role is invalid");
      }
      const existing = room.members.get(user.id);
      if (existing) {
        if (existing.role !== input.requestedRole) {
          fail("conflict", "already joined with a different role");
        }
        return toMembership(room, existing);
      }
      if (room.phase !== "lobby") fail("invalid_state", "joins are closed");
      if (room.members.size >= room.rules.maxMembers) fail("conflict", "room is full");
      const cap = input.requestedRole === "hunter" ? room.caps.hunters : room.caps.runners;
      if (countRole(room, input.requestedRole) >= cap) {
        fail("conflict", `no ${input.requestedRole} slots remain`);
      }
      const member: MemberRec = {
        id: this.next("mem"),
        userId: user.id,
        clientId: user.clientId,
        displayName: user.displayName,
        role: input.requestedRole,
        connection: "connected",
        disconnectReason: null,
        jailed: false,
        lastSeenAt: this.clock.now(),
      };
      room.members.set(user.id, member);
      this.emit(events, room, {
        type: "member",
        membershipId: member.id,
        userId: member.userId,
        connection: member.connection,
      });
      return toMembership(room, member);
    });
  }

  listMembers(session: AuthSession, roomId: string): Promise<Membership[]> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      this.requireMember(room, user.id);
      this.sweep(room);
      return [...room.members.values()].map((member) => toMembership(room, member));
    });
  }

  assignRole(session: AuthSession, input: AssignRoleInput): Promise<Membership> {
    return this.inRoom(session, input.roomId, ({ user, room }) => {
      this.requireHost(room, user.id);
      if (room.phase !== "lobby") fail("invalid_state", "roles are locked");
      const target = room.members.get(input.userId);
      if (!target) fail("not_found", "player is not in the room");
      if (input.role !== "hunter" && input.role !== "runner") {
        fail("invalid_argument", "role is invalid");
      }
      if (target.role === input.role) return toMembership(room, target);
      const cap = input.role === "hunter" ? room.caps.hunters : room.caps.runners;
      if (countRole(room, input.role) >= cap) fail("conflict", `no ${input.role} slots remain`);
      target.role = input.role;
      return toMembership(room, target);
    });
  }

  startGame(session: AuthSession, input: StartGameInput): Promise<GameSnapshot> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      this.requireHost(room, user.id);
      rejectClockProbe(input.claimedWinner, input.claimedEndsAt);
      if (room.phase !== "lobby") fail("invalid_state", "game has already started");
      if (countRole(room, "hunter") < 1 || countRole(room, "runner") < 1) {
        fail("invalid_state", "the roster needs a hunter and a runner");
      }
      const now = this.clock.now();
      room.phase = "live";
      room.remainingMs = room.rules.durationMs;
      room.endsAt = now + room.remainingMs;
      room.victory = null;
      room.pause = null;
      for (const member of room.members.values()) {
        if (member.connection === "connected") member.lastSeenAt = now;
      }
      this.emit(events, room, { type: "phase", phase: room.phase, at: now });
      return this.snapshot(room);
    });
  }

  getSnapshot(session: AuthSession, roomId: string): Promise<GameSnapshot> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      this.requireMember(room, user.id);
      return this.snapshot(room);
    });
  }

  publishLocation(session: AuthSession, input: PublishLocationInput): Promise<LocationSample> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const member = this.requireMember(room, user.id);
      rejectClaimedUser(session, input.claimedUserId);
      this.requireLive(room);
      this.noteActivity(room, member);
      const stored = this.readFix(room, user.id, input);
      room.locations.set(user.id, stored);
      const sample = asSample(stored, member.jailed ? "jailed" : "self");
      this.emit(events, room, { type: "location", sample });
      return clone(sample);
    });
  }

  visibleLocations(session: AuthSession, roomId: string): Promise<LocationSample[]> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      const viewer = this.requireMember(room, user.id);
      this.sweep(room);
      return this.locationsFor(room, viewer);
    });
  }

  triggerReveal(session: AuthSession, input: RoomScope): Promise<Reveal> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const member = this.requireMember(room, user.id);
      if (member.role !== "hunter" && room.hostUserId !== user.id) {
        fail("forbidden", "only a hunter can reveal locations");
      }
      this.requireLive(room);
      this.noteActivity(room, member);
      const now = this.clock.now();
      const samples: StoredLocation[] = [];
      for (const each of room.members.values()) {
        if (each.role !== "runner" || each.connection !== "connected") continue;
        const location = room.locations.get(each.userId);
        if (!location) continue;
        samples.push(clone(location));
      }
      const reveal: RevealRec = { id: this.next("rev"), at: now, samples };
      room.reveals.push(reveal);
      const visible = samples.map((sample) => asSample(sample, "reveal", reveal.id));
      this.emit(events, room, { type: "reveal", revealId: reveal.id, at: now, samples: visible });
      return { id: reveal.id, roomId: room.id, at: now, samples: clone(visible) };
    });
  }

  requestTag(session: AuthSession, input: TagRequestInput): Promise<Tag> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const hunter = this.requireMember(room, user.id);
      rejectClaimedUser(session, input.claimedUserId);
      if (hunter.role !== "hunter") fail("forbidden", "only a hunter can tag");
      if (!input.idempotencyKey) fail("invalid_argument", "idempotency key is required");
      const prior = room.tags.find(
        (tag) =>
          tag.idempotencyKey === input.idempotencyKey &&
          tag.hunterUserId === user.id &&
          tag.round === room.round,
      );
      if (prior) return clone(prior);
      this.requireLive(room);
      this.noteActivity(room, hunter);
      if (hunter.jailed) fail("forbidden", "a jailed hunter cannot tag");
      const target = room.members.get(input.targetUserId);
      if (!target) fail("not_found", "target is not in the room");
      if (target.role !== "runner") fail("invalid_argument", "target is not a runner");
      if (target.jailed) fail("conflict", "runner is already jailed");
      if (target.connection !== "connected") fail("invalid_state", "runner is disconnected");
      const open = room.tags.find(
        (tag) =>
          tag.round === room.round &&
          tag.runnerUserId === target.userId &&
          (tag.status === "pending" || tag.status === "confirmed" || tag.status === "disputed"),
      );
      if (open) fail("conflict", "runner already has an open tag");
      const distance = this.distance(room, hunter.userId, target.userId);
      if (distance > room.rules.tagRadiusMeters) fail("out_of_range", "players are outside tag range");
      const now = this.clock.now();
      const authoritative = room.rules.tagConfirmMode === "authoritative";
      const tag: Tag = {
        id: this.next("tag"),
        roomId: room.id,
        round: room.round,
        hunterUserId: hunter.userId,
        runnerUserId: target.userId,
        status: authoritative ? "confirmed" : "pending",
        idempotencyKey: input.idempotencyKey,
        requestedAt: now,
        distanceMeters: distance,
      };
      if (authoritative) {
        tag.confirmedAt = now;
        target.jailed = true;
      }
      room.tags.push(tag);
      this.emit(events, room, { type: "tag", tag: clone(tag) });
      if (authoritative) this.maybeVictory(room, events);
      return clone(tag);
    });
  }

  confirmTag(session: AuthSession, input: TagRef): Promise<Tag> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      this.requireMember(room, user.id);
      const tag = this.mustTag(room, input.tagId);
      if (user.id !== tag.runnerUserId) fail("forbidden", "only the tagged runner can confirm");
      if (tag.status === "confirmed") return clone(tag);
      if (tag.status !== "pending") fail("invalid_state", "tag cannot be confirmed");
      this.requireLive(room);
      const runner = this.requireMember(room, tag.runnerUserId);
      const hunter = this.requireMember(room, tag.hunterUserId);
      this.requireConnected(runner);
      this.requireConnected(hunter);
      const distance = this.distance(room, hunter.userId, runner.userId);
      if (distance > room.rules.tagRadiusMeters) {
        fail("out_of_range", "players are no longer in tag range");
      }
      tag.status = "confirmed";
      tag.confirmedAt = this.clock.now();
      tag.distanceMeters = distance;
      runner.jailed = true;
      this.emit(events, room, { type: "tag", tag: clone(tag) });
      this.maybeVictory(room, events);
      return clone(tag);
    });
  }

  disputeTag(session: AuthSession, input: TagRef): Promise<Tag> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      this.requireMember(room, user.id);
      const tag = this.mustTag(room, input.tagId);
      if (user.id !== tag.runnerUserId) fail("forbidden", "only the tagged runner can dispute");
      if (tag.status === "disputed") return clone(tag);
      if (tag.status === "rejected") fail("invalid_state", "tag is already resolved");
      this.requireLive(room);
      if (tag.status === "confirmed") {
        const confirmedAt = tag.confirmedAt ?? this.clock.now();
        if (this.clock.now() - confirmedAt > room.rules.disputeWindowMs) {
          fail("invalid_state", "dispute window has closed");
        }
      } else if (tag.status !== "pending") {
        fail("invalid_state", "tag cannot be disputed");
      }
      tag.status = "disputed";
      tag.disputedAt = this.clock.now();
      this.emit(events, room, { type: "tag", tag: clone(tag) });
      return clone(tag);
    });
  }

  resolveDispute(session: AuthSession, input: ResolveDisputeInput): Promise<Tag> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      this.requireHost(room, user.id);
      const tag = this.mustTag(room, input.tagId);
      if (input.decision !== "upheld" && input.decision !== "denied") {
        fail("invalid_argument", "resolution is invalid");
      }
      if (tag.resolvedAt !== undefined) {
        if (tag.resolution === input.decision) return clone(tag);
        fail("conflict", "dispute was already resolved");
      }
      if (tag.status !== "disputed") fail("invalid_state", "tag is not disputed");
      this.requireLive(room);
      tag.resolvedAt = this.clock.now();
      tag.resolution = input.decision;
      if (input.decision === "upheld") {
        tag.status = "rejected";
        this.unjailIfReleased(room, tag.runnerUserId);
      } else {
        tag.status = "confirmed";
        tag.confirmedAt = tag.confirmedAt ?? this.clock.now();
        const runner = this.requireMember(room, tag.runnerUserId);
        runner.jailed = true;
      }
      this.emit(events, room, { type: "tag", tag: clone(tag) });
      if (input.decision === "denied") this.maybeVictory(room, events);
      return clone(tag);
    });
  }

  jailbreak(session: AuthSession, input: JailbreakInput): Promise<Jailbreak> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const rescuer = this.requireMember(room, user.id);
      if (rescuer.role !== "runner") fail("forbidden", "only a runner can jailbreak");
      if (input.runnerUserId === rescuer.userId) {
        fail("forbidden", "a runner cannot jailbreak themselves");
      }
      const target = room.members.get(input.runnerUserId);
      if (!target || target.role !== "runner") fail("not_found", "runner is not in the room");
      this.requireLive(room);
      if (!target.jailed) fail("invalid_state", "runner is not jailed");
      if (rescuer.jailed) fail("invalid_state", "jailed runners cannot rescue");
      this.requireConnected(rescuer);
      this.requireConnected(target);
      const distance = this.distance(room, rescuer.userId, target.userId);
      if (distance > room.rules.jailbreakRadiusMeters) {
        fail("out_of_range", "rescuer is outside jailbreak range");
      }
      target.jailed = false;
      const record: Jailbreak = {
        id: this.next("jb"),
        roomId: room.id,
        round: room.round,
        rescuerUserId: rescuer.userId,
        runnerUserId: target.userId,
        at: this.clock.now(),
        distanceMeters: distance,
      };
      room.jailbreaks.push(record);
      this.emit(events, room, { type: "jailbreak", jailbreak: clone(record) });
      return clone(record);
    });
  }

  pauseForSafety(session: AuthSession, input: RoomScope): Promise<GameSnapshot> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const member = this.requireMember(room, user.id);
      this.requireConnected(member);
      if (room.phase !== "live") fail("invalid_state", "game is not live");
      const now = this.clock.now();
      room.remainingMs = this.remaining(room);
      room.endsAt = null;
      room.phase = "paused";
      room.pause = { byUserId: member.userId, at: now };
      this.emit(events, room, { type: "phase", phase: "paused", at: now });
      return this.snapshot(room);
    });
  }

  resume(session: AuthSession, input: RoomScope): Promise<GameSnapshot> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const member = this.requireMember(room, user.id);
      if (room.phase !== "paused" || !room.pause) fail("invalid_state", "game is not paused");
      const allowed = member.userId === room.hostUserId || member.userId === room.pause.byUserId;
      if (!allowed) fail("forbidden", "only the host or the player who paused can resume");
      this.requireConnected(member);
      const now = this.clock.now();
      room.phase = "live";
      room.endsAt = now + room.remainingMs;
      room.pause = null;
      for (const each of room.members.values()) {
        if (each.connection === "connected") each.lastSeenAt = now;
      }
      this.emit(events, room, { type: "phase", phase: "live", at: now });
      return this.snapshot(room);
    });
  }

  heartbeat(session: AuthSession, input: RoomScope): Promise<Membership> {
    return this.inRoom(session, input.roomId, ({ user, room }) => {
      const member = this.requireMember(room, user.id);
      this.noteActivity(room, member);
      return toMembership(room, member);
    });
  }

  disconnect(session: AuthSession, input: RoomScope): Promise<Membership> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const member = this.requireMember(room, user.id);
      member.connection = "disconnected";
      member.disconnectReason = "explicit";
      this.emit(events, room, {
        type: "member",
        membershipId: member.id,
        userId: member.userId,
        connection: "disconnected",
      });
      return toMembership(room, member);
    });
  }

  reconnect(session: AuthSession, input: RoomScope): Promise<Membership> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      const member = this.requireMember(room, user.id);
      member.connection = "connected";
      member.disconnectReason = null;
      member.lastSeenAt = this.clock.now();
      this.emit(events, room, {
        type: "member",
        membershipId: member.id,
        userId: member.userId,
        connection: "connected",
      });
      return toMembership(room, member);
    });
  }

  expireTimer(session: AuthSession, input: ExpireTimerInput): Promise<GameSnapshot> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      this.requireMember(room, user.id);
      rejectClockProbe(input.claimedWinner, undefined);
      if (room.phase === "ended") return this.snapshot(room);
      if (room.phase !== "live" || room.endsAt === null) {
        fail("invalid_state", "the timer is not running");
      }
      if (this.clock.now() < room.endsAt) fail("invalid_state", "the timer has not expired");
      const runners = [...room.members.values()].filter((member) => member.role === "runner");
      const winner: Winner = runners.every((member) => member.jailed) ? "hunters" : "runners";
      this.end(room, events, winner, "timer_expired");
      return this.snapshot(room);
    });
  }

  victory(session: AuthSession, roomId: string): Promise<Victory | null> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      this.requireMember(room, user.id);
      return room.victory ? clone(room.victory) : null;
    });
  }

  rematch(session: AuthSession, input: RematchInput): Promise<GameSnapshot> {
    return this.inRoom(session, input.roomId, ({ user, room, events }) => {
      this.requireHost(room, user.id);
      rejectClockProbe(input.claimedWinner, undefined);
      if (room.phase !== "ended") fail("invalid_state", "rematch is only available after the game ends");
      room.round += 1;
      room.phase = "lobby";
      room.tags = [];
      room.jailbreaks = [];
      room.reveals = [];
      room.locations.clear();
      room.victory = null;
      room.pause = null;
      room.endsAt = null;
      room.remainingMs = room.rules.durationMs;
      for (const member of room.members.values()) member.jailed = false;
      this.emit(events, room, { type: "phase", phase: "lobby", at: this.clock.now() });
      return this.snapshot(room);
    });
  }

  listTags(session: AuthSession, roomId: string): Promise<Tag[]> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      this.requireMember(room, user.id);
      return clone(room.tags);
    });
  }

  listJailbreaks(session: AuthSession, roomId: string): Promise<Jailbreak[]> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      this.requireMember(room, user.id);
      return clone(room.jailbreaks);
    });
  }

  subscribe(
    session: AuthSession,
    roomId: string,
    onEvent: (event: GameEvent) => void,
  ): Promise<Unsubscribe> {
    return this.inRoom(session, roomId, ({ user, room }) => {
      this.requireMember(room, user.id);
      const id = this.next("lis");
      room.listeners.set(id, { userId: user.id, fn: onEvent });
      return () => {
        room.listeners.delete(id);
      };
    });
  }

  private authenticateSync(input: AuthenticateInput): AuthSession {
    if (!input.clientId || !input.displayName) {
      fail("invalid_argument", "client id and display name are required");
    }
    if (!input.networkAddress) fail("invalid_argument", "network address is required");
    const injected = this.ctx.config.auth.injectedFailures.find((item) => item.clientId === input.clientId);
    if (injected) {
      fail(injected.code, injected.message, injected.code === "rate_limited" ? 60_000 : undefined);
    }
    if (input.refreshToken) {
      this.consumeToken(input.networkAddress);
      const existing = this.usersByRefresh.get(input.refreshToken);
      if (!existing) fail("unauthenticated", "refresh token is not valid");
      this.usersByAccess.delete(existing.accessToken);
      existing.accessToken = this.next("atk");
      this.usersByAccess.set(existing.accessToken, existing);
      return toSession(existing);
    }
    if (input.mode === "anonymous") this.consumeAnonymous(input.networkAddress);
    else this.consumeToken(input.networkAddress);
    const user: UserRec = {
      id: this.next("usr"),
      clientId: input.clientId,
      displayName: input.displayName,
      accessToken: this.next("atk"),
      refreshToken: this.next("rtk"),
      anonymous: input.mode === "anonymous",
      networkAddress: input.networkAddress,
    };
    this.usersByAccess.set(user.accessToken, user);
    this.usersByRefresh.set(user.refreshToken, user);
    return toSession(user);
  }

  private consumeAnonymous(networkAddress: string): void {
    const capacity = this.ctx.config.auth.anonymousPerIpPerHour;
    this.consume(`anon:${networkAddress}`, capacity, capacity ?? 0, 3_600_000);
  }

  private consumeToken(networkAddress: string): void {
    const capacity = this.ctx.config.auth.tokenBurst;
    const sustained = this.ctx.config.auth.tokenSustainedPer5Min ?? 0;
    this.consume(`token:${networkAddress}`, capacity, sustained, 300_000);
  }

  /** Refill uses integer-friendly (elapsed * numerator) / denominator so a 2 minute wait restores one of 30 hourly tokens. */
  private consume(
    key: string,
    capacity: number | null,
    refillNumerator: number,
    refillDenominator: number,
  ): void {
    if (capacity === null) return;
    if (capacity <= 0 || refillNumerator <= 0 || refillDenominator <= 0) {
      fail("rate_limited", "authentication rate limit exceeded for this network", 60_000);
    }
    const now = this.clock.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, updatedAt: now };
      this.buckets.set(key, bucket);
    } else {
      const gained = ((now - bucket.updatedAt) * refillNumerator) / refillDenominator;
      bucket.tokens = Math.min(capacity, bucket.tokens + gained);
      bucket.updatedAt = now;
    }
    if (bucket.tokens < 1) {
      const missing = 1 - bucket.tokens;
      const retryAfterMs = Math.ceil((missing * refillDenominator) / refillNumerator);
      fail("rate_limited", "authentication rate limit exceeded for this network", retryAfterMs);
    }
    bucket.tokens -= 1;
  }

  private async inRoom<T>(session: AuthSession, roomId: string, fn: (ctx: RoomCtx) => T): Promise<T> {
    const events: Delivery[] = [];
    const result = await this.mutex.run(`room:${roomId}`, () => {
      const user = this.requireSession(session);
      const room = this.rooms.get(roomId);
      if (!room) fail("not_found", "room not found");
      return fn({ user, room, events });
    });
    this.deliver(events);
    return result;
  }

  private requireSession(session: AuthSession): UserRec {
    const user = this.usersByAccess.get(session.accessToken);
    if (!user || user.id !== session.userId) fail("unauthenticated", "session is not valid");
    return user;
  }

  private requireMember(room: RoomRec, userId: string): MemberRec {
    const member = room.members.get(userId);
    if (!member) fail("unauthorized", "not a member of this room");
    return member;
  }

  private requireHost(room: RoomRec, userId: string): MemberRec {
    const member = this.requireMember(room, userId);
    if (room.hostUserId !== userId) fail("forbidden", "host only");
    return member;
  }

  private requireLive(room: RoomRec): void {
    if (room.phase === "paused") fail("invalid_state", "game is paused");
    if (room.phase !== "live") fail("invalid_state", `game is ${room.phase}`);
  }

  private requireConnected(member: MemberRec): void {
    if (member.connection === "disconnected") fail("invalid_state", "player is disconnected");
  }

  private noteActivity(room: RoomRec, member: MemberRec): void {
    if (member.connection === "disconnected" && member.disconnectReason === "explicit") {
      fail("invalid_state", "disconnected");
    }
    member.connection = "connected";
    member.disconnectReason = null;
    member.lastSeenAt = this.clock.now();
    this.sweep(room);
  }

  /** Presence does not expire during a safety pause. Reading the snapshot still sweeps a live game. */
  private sweep(room: RoomRec): void {
    if (room.phase !== "live") return;
    const now = this.clock.now();
    for (const member of room.members.values()) {
      if (
        member.connection === "connected" &&
        now - member.lastSeenAt > room.rules.presenceTimeoutMs
      ) {
        member.connection = "disconnected";
        member.disconnectReason = "timeout";
      }
    }
  }

  private readFix(room: RoomRec, userId: string, input: PublishLocationInput): StoredLocation {
    if (!Number.isFinite(input.accuracyMeters) || input.accuracyMeters < 0) {
      fail("invalid_argument", "accuracy is invalid");
    }
    if (
      !input.point ||
      !Number.isFinite(input.point.lat) ||
      !Number.isFinite(input.point.lng) ||
      input.point.lat < -90 ||
      input.point.lat > 90 ||
      input.point.lng < -180 ||
      input.point.lng > 180
    ) {
      fail("invalid_argument", "location is not a valid coordinate");
    }
    if (!Number.isFinite(input.recordedAt)) fail("invalid_argument", "location timestamp is invalid");
    const stored: StoredLocation = {
      userId,
      point: { lat: input.point.lat, lng: input.point.lng },
      recordedAt: input.recordedAt,
      accuracyMeters: input.accuracyMeters,
    };
    this.assertFresh(room, stored);
    return stored;
  }

  private assertFresh(room: RoomRec, sample: StoredLocation): void {
    const now = this.clock.now();
    if (sample.recordedAt - now > room.rules.maxClockSkewMs) {
      fail("invalid_argument", "location timestamp is in the future");
    }
    if (now - sample.recordedAt > room.rules.staleAfterMs) fail("stale_gps", "location is stale");
    if (sample.accuracyMeters > room.rules.maxAccuracyMeters) {
      fail("stale_gps", "location accuracy is too poor");
    }
  }

  private distance(room: RoomRec, leftUserId: string, rightUserId: string): number {
    const left = room.locations.get(leftUserId);
    const right = room.locations.get(rightUserId);
    if (!left || !right) fail("stale_gps", "location is missing");
    this.assertFresh(room, left);
    this.assertFresh(room, right);
    return haversineMeters(left.point, right.point);
  }

  private locationsFor(room: RoomRec, viewer: MemberRec): LocationSample[] {
    const samples: LocationSample[] = [];
    const self = room.locations.get(viewer.userId);
    if (self) samples.push(asSample(self, "self"));
    for (const member of room.members.values()) {
      if (member.userId === viewer.userId || !member.jailed) continue;
      const location = room.locations.get(member.userId);
      if (location) samples.push(asSample(location, "jailed"));
    }
    if (viewer.role === "hunter") {
      const reveal = room.reveals[room.reveals.length - 1];
      if (reveal) {
        for (const sample of reveal.samples) {
          const member = room.members.get(sample.userId);
          if (!member || member.jailed || member.userId === viewer.userId) continue;
          samples.push(asSample(sample, "reveal", reveal.id));
        }
      }
    }
    return clone(samples);
  }

  private maybeVictory(room: RoomRec, events: Delivery[]): void {
    if (room.phase !== "live") return;
    const runners = [...room.members.values()].filter((member) => member.role === "runner");
    if (runners.length > 0 && runners.every((member) => member.jailed)) {
      this.end(room, events, "hunters", "all_runners_jailed");
    }
  }

  private end(room: RoomRec, events: Delivery[], winner: Winner, reason: VictoryReason): void {
    const now = this.clock.now();
    room.phase = "ended";
    room.victory = { winner, reason, at: now };
    room.remainingMs = 0;
    room.endsAt = null;
    room.pause = null;
    this.emit(events, room, { type: "victory", victory: { winner, reason, at: now } });
    this.emit(events, room, { type: "phase", phase: "ended", at: now });
  }

  private unjailIfReleased(room: RoomRec, userId: string): void {
    const stillConfirmed = room.tags.some(
      (tag) => tag.round === room.round && tag.runnerUserId === userId && tag.status === "confirmed",
    );
    if (stillConfirmed) return;
    const member = room.members.get(userId);
    if (member) member.jailed = false;
  }

  private mustTag(room: RoomRec, tagId: string): Tag {
    const tag = room.tags.find((item) => item.id === tagId);
    if (!tag) fail("not_found", "tag not found");
    return tag;
  }

  private remaining(room: RoomRec): number {
    if (room.phase === "ended") return 0;
    if (room.phase === "live" && room.endsAt !== null) {
      return Math.max(0, room.endsAt - this.clock.now());
    }
    return room.remainingMs;
  }

  private snapshot(room: RoomRec): GameSnapshot {
    this.sweep(room);
    const last = room.reveals[room.reveals.length - 1];
    return {
      roomId: room.id,
      code: room.code,
      hostUserId: room.hostUserId,
      phase: room.phase,
      round: room.round,
      remainingMs: this.remaining(room),
      rules: { ...room.rules },
      caps: { ...room.caps },
      members: [...room.members.values()].map((member) => toSummary(member)),
      pause: room.pause ? { ...room.pause } : null,
      victory: room.victory ? { ...room.victory } : null,
      revealCount: room.reveals.length,
      lastRevealAt: last ? last.at : null,
    };
  }

  private emit(events: Delivery[], room: RoomRec, event: GameEvent): void {
    events.push({ room, event });
  }

  private deliver(events: Delivery[]): void {
    for (const delivery of events) {
      const listeners = [...delivery.room.listeners.values()];
      for (const listener of listeners) {
        const member = delivery.room.members.get(listener.userId);
        if (!member) continue;
        const event = redact(member, delivery.event);
        if (!event) continue;
        try {
          listener.fn(clone(event));
        } catch {
          // One listener cannot stall the rest of the room.
        }
      }
    }
  }

  private next(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  private nextCode(): string {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      let code = "";
      for (let index = 0; index < 6; index += 1) {
        code += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      }
      if (!this.codes.has(code)) return code;
    }
    fail("unavailable", "could not allocate a room code");
  }
}

export function createMemoryBackend(ctx: AdapterContext): MemoryBackend {
  return new MemoryBackend(ctx.clock, ctx);
}

function mergeRules(base: GameRules, patch: Partial<GameRules> | undefined): GameRules {
  const next: GameRules = { ...base };
  if (!patch) return next;
  for (const key of Object.keys(patch) as (keyof GameRules)[]) {
    const value = patch[key];
    if (value !== undefined) {
      next[key] = value as never;
    }
  }
  return next;
}

function validateRules(rules: GameRules): void {
  const range = (value: number, min: number, max: number, label: string) => {
    if (!Number.isFinite(value) || value < min || value > max) {
      fail("invalid_argument", `${label} is outside the allowed range`);
    }
  };
  range(rules.durationMs, 1_000, 3 * 60 * 60 * 1000, "duration");
  range(rules.tagRadiusMeters, 1, 100, "tag radius");
  range(rules.jailbreakRadiusMeters, 1, 100, "jailbreak radius");
  range(rules.staleAfterMs, 500, 5 * 60 * 1000, "stale window");
  range(rules.maxAccuracyMeters, 1, 100, "accuracy limit");
  range(rules.revealPeriodMs, 1_000, 10 * 60 * 1000, "reveal period");
  range(rules.disputeWindowMs, 1_000, 5 * 60 * 1000, "dispute window");
  range(rules.presenceTimeoutMs, 1_000, 10 * 60 * 1000, "presence timeout");
  range(rules.maxMembers, 2, 100, "member cap");
  range(rules.maxClockSkewMs, 0, 60_000, "clock skew");
  if (rules.tagConfirmMode !== "runner" && rules.tagConfirmMode !== "authoritative") {
    fail("invalid_argument", "tag confirmation mode is invalid");
  }
}

function validateCaps(caps: RosterCaps, rules: GameRules): void {
  if (!Number.isInteger(caps.hunters) || !Number.isInteger(caps.runners)) {
    fail("invalid_argument", "roster caps must be whole numbers");
  }
  if (caps.hunters < 1 || caps.runners < 1) {
    fail("invalid_argument", "roster needs a hunter and a runner");
  }
  if (caps.hunters + caps.runners > rules.maxMembers) {
    fail("invalid_argument", "roster exceeds the member cap");
  }
}

function rejectClaimedUser(session: AuthSession, claimedUserId: string | undefined): void {
  if (claimedUserId !== undefined && claimedUserId !== session.userId) {
    fail("forbidden", "client cannot act as another user");
  }
}

function rejectClockProbe(claimedWinner: Winner | undefined, claimedEndsAt: number | undefined): void {
  if (claimedWinner !== undefined || claimedEndsAt !== undefined) {
    fail("forbidden", "client cannot set the winner or the clock");
  }
}

function countRole(room: RoomRec, role: Role): number {
  let count = 0;
  for (const member of room.members.values()) {
    if (member.role === role) count += 1;
  }
  return count;
}

function toSession(user: UserRec): AuthSession {
  return {
    userId: user.id,
    clientId: user.clientId,
    displayName: user.displayName,
    accessToken: user.accessToken,
    refreshToken: user.refreshToken,
    anonymous: user.anonymous,
    networkAddress: user.networkAddress,
  };
}

function toRoom(room: RoomRec): Room {
  return {
    id: room.id,
    code: room.code,
    hostUserId: room.hostUserId,
    phase: room.phase,
    round: room.round,
    caps: { ...room.caps },
    rules: { ...room.rules },
  };
}

function toMembership(room: RoomRec, member: MemberRec): Membership {
  return {
    id: member.id,
    roomId: room.id,
    userId: member.userId,
    clientId: member.clientId,
    displayName: member.displayName,
    role: member.role,
    connection: member.connection,
    disconnectReason: member.disconnectReason,
    jailed: member.jailed,
    lastSeenAt: member.lastSeenAt,
  };
}

function toSummary(member: MemberRec): MemberSummary {
  return {
    membershipId: member.id,
    userId: member.userId,
    clientId: member.clientId,
    displayName: member.displayName,
    role: member.role,
    connection: member.connection,
    disconnectReason: member.disconnectReason,
    jailed: member.jailed,
    lastSeenAt: member.lastSeenAt,
  };
}

function asSample(
  sample: StoredLocation,
  visibility: LocationVisibility,
  revealId?: string,
): LocationSample {
  const next: LocationSample = {
    userId: sample.userId,
    point: { lat: sample.point.lat, lng: sample.point.lng },
    recordedAt: sample.recordedAt,
    accuracyMeters: sample.accuracyMeters,
    visibility,
  };
  if (revealId) next.revealId = revealId;
  return next;
}

function redact(viewer: MemberRec, event: GameEvent): GameEvent | null {
  if (event.type === "location") {
    if (event.sample.visibility === "jailed" || event.sample.userId === viewer.userId) return event;
    return null;
  }
  if (event.type === "reveal") {
    const samples = event.samples.filter(
      (sample) => sample.userId === viewer.userId || viewer.role === "hunter",
    );
    return { ...event, samples };
  }
  return event;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
