import type { ManhuntBackend } from "./adapter";
import { isManhuntError, type ErrorCode } from "./errors";
import type { Metrics } from "./metrics";
import type {
  AssignRoleInput,
  AuthSession,
  AuthenticateInput,
  ClockControl,
  CreateRoomInput,
  ExpireTimerInput,
  GameEvent,
  GameSnapshot,
  Jailbreak,
  JailbreakInput,
  JoinRoomInput,
  LocationSample,
  Membership,
  PublishLocationInput,
  RematchInput,
  ResolveDisputeInput,
  Reveal,
  Room,
  RoomScope,
  StartGameInput,
  Tag,
  TagRef,
  TagRequestInput,
  Unsubscribe,
  Victory,
} from "./types";

type Expected = ErrorCode[];

/**
 * Records wall-clock latency and separates expected rejections from failures.
 * Expected codes still throw; callers that probe a rejection must catch them.
 */
export class MeasuredBackend implements ManhuntBackend {
  readonly clockControl: ClockControl;
  readonly raw: ManhuntBackend;
  private readonly metrics: Metrics;

  constructor(raw: ManhuntBackend, metrics: Metrics) {
    this.raw = raw;
    this.clockControl = raw.clockControl;
    this.metrics = metrics;
  }

  time<T>(operation: string, expected: Expected, fn: () => Promise<T>): Promise<T> {
    const started = performance.now();
    return fn().then(
      (value) => {
        this.metrics.record(operation, performance.now() - started, "ok");
        return value;
      },
      (error: unknown) => {
        const code = isManhuntError(error) ? error.code : "unavailable";
        const outcome = expected.includes(code) ? "expected" : "unexpected";
        this.metrics.record(operation, performance.now() - started, outcome, code);
        throw error;
      },
    );
  }

  authenticate(input: AuthenticateInput, expected: Expected = []): Promise<AuthSession> {
    return this.time("authenticate", expected, () => this.raw.authenticate(input));
  }

  createRoom(session: AuthSession, input: CreateRoomInput, expected: Expected = []): Promise<Room> {
    return this.time("createRoom", expected, () => this.raw.createRoom(session, input));
  }

  joinRoom(session: AuthSession, input: JoinRoomInput, expected: Expected = []): Promise<Membership> {
    return this.time("joinRoom", expected, () => this.raw.joinRoom(session, input));
  }

  listMembers(session: AuthSession, roomId: string, expected: Expected = []): Promise<Membership[]> {
    return this.time("listMembers", expected, () => this.raw.listMembers(session, roomId));
  }

  assignRole(session: AuthSession, input: AssignRoleInput, expected: Expected = []): Promise<Membership> {
    return this.time("assignRole", expected, () => this.raw.assignRole(session, input));
  }

  startGame(session: AuthSession, input: StartGameInput, expected: Expected = []): Promise<GameSnapshot> {
    return this.time("startGame", expected, () => this.raw.startGame(session, input));
  }

  getSnapshot(session: AuthSession, roomId: string, expected: Expected = []): Promise<GameSnapshot> {
    return this.time("getSnapshot", expected, () => this.raw.getSnapshot(session, roomId));
  }

  publishLocation(
    session: AuthSession,
    input: PublishLocationInput,
    expected: Expected = [],
  ): Promise<LocationSample> {
    return this.time("publishLocation", expected, () => this.raw.publishLocation(session, input));
  }

  visibleLocations(
    session: AuthSession,
    roomId: string,
    expected: Expected = [],
  ): Promise<LocationSample[]> {
    return this.time("visibleLocations", expected, () => this.raw.visibleLocations(session, roomId));
  }

  triggerReveal(session: AuthSession, input: RoomScope, expected: Expected = []): Promise<Reveal> {
    return this.time("triggerReveal", expected, () => this.raw.triggerReveal(session, input));
  }

  requestTag(session: AuthSession, input: TagRequestInput, expected: Expected = []): Promise<Tag> {
    return this.time("requestTag", expected, () => this.raw.requestTag(session, input));
  }

  confirmTag(session: AuthSession, input: TagRef, expected: Expected = []): Promise<Tag> {
    return this.time("confirmTag", expected, () => this.raw.confirmTag(session, input));
  }

  disputeTag(session: AuthSession, input: TagRef, expected: Expected = []): Promise<Tag> {
    return this.time("disputeTag", expected, () => this.raw.disputeTag(session, input));
  }

  resolveDispute(
    session: AuthSession,
    input: ResolveDisputeInput,
    expected: Expected = [],
  ): Promise<Tag> {
    return this.time("resolveDispute", expected, () => this.raw.resolveDispute(session, input));
  }

  jailbreak(session: AuthSession, input: JailbreakInput, expected: Expected = []): Promise<Jailbreak> {
    return this.time("jailbreak", expected, () => this.raw.jailbreak(session, input));
  }

  pauseForSafety(session: AuthSession, input: RoomScope, expected: Expected = []): Promise<GameSnapshot> {
    return this.time("pauseForSafety", expected, () => this.raw.pauseForSafety(session, input));
  }

  resume(session: AuthSession, input: RoomScope, expected: Expected = []): Promise<GameSnapshot> {
    return this.time("resume", expected, () => this.raw.resume(session, input));
  }

  heartbeat(session: AuthSession, input: RoomScope, expected: Expected = []): Promise<Membership> {
    return this.time("heartbeat", expected, () => this.raw.heartbeat(session, input));
  }

  disconnect(session: AuthSession, input: RoomScope, expected: Expected = []): Promise<Membership> {
    return this.time("disconnect", expected, () => this.raw.disconnect(session, input));
  }

  reconnect(session: AuthSession, input: RoomScope, expected: Expected = []): Promise<Membership> {
    return this.time("reconnect", expected, () => this.raw.reconnect(session, input));
  }

  expireTimer(session: AuthSession, input: ExpireTimerInput, expected: Expected = []): Promise<GameSnapshot> {
    return this.time("expireTimer", expected, () => this.raw.expireTimer(session, input));
  }

  victory(session: AuthSession, roomId: string, expected: Expected = []): Promise<Victory | null> {
    return this.time("victory", expected, () => this.raw.victory(session, roomId));
  }

  rematch(session: AuthSession, input: RematchInput, expected: Expected = []): Promise<GameSnapshot> {
    return this.time("rematch", expected, () => this.raw.rematch(session, input));
  }

  listTags(session: AuthSession, roomId: string, expected: Expected = []): Promise<Tag[]> {
    return this.time("listTags", expected, () => this.raw.listTags(session, roomId));
  }

  listJailbreaks(session: AuthSession, roomId: string, expected: Expected = []): Promise<Jailbreak[]> {
    return this.time("listJailbreaks", expected, () => this.raw.listJailbreaks(session, roomId));
  }

  subscribe(
    session: AuthSession,
    roomId: string,
    onEvent: (event: GameEvent) => void,
    expected: Expected = [],
  ): Promise<Unsubscribe> {
    return this.time("subscribe", expected, () => this.raw.subscribe(session, roomId, onEvent));
  }
}
