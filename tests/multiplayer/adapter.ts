import type { Clock } from "./clock";
import type { SimulationConfig } from "./config";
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

/**
 * Domain contract for the game backend.
 *
 * Method names are operations, not database RPC or table names.
 * The integration agent implements AdapterFactory and maps each method onto
 * the finished API. Throw ManhuntError with the codes documented in
 * docs/TEST_PLAN.md. Authorization is decided from the session token.
 * Client-supplied user ids, winners, and timers are probes and must be rejected.
 *
 * Every mutating check-and-set (join cap, tag, jailbreak, rematch, expire)
 * must be atomic. Two parallel tag requests for the same runner must produce
 * one tag.
 */
export interface ManhuntBackend {
  readonly clockControl: ClockControl;

  authenticate(input: AuthenticateInput): Promise<AuthSession>;
  createRoom(session: AuthSession, input: CreateRoomInput): Promise<Room>;
  joinRoom(session: AuthSession, input: JoinRoomInput): Promise<Membership>;
  listMembers(session: AuthSession, roomId: string): Promise<Membership[]>;
  assignRole(session: AuthSession, input: AssignRoleInput): Promise<Membership>;
  startGame(session: AuthSession, input: StartGameInput): Promise<GameSnapshot>;
  getSnapshot(session: AuthSession, roomId: string): Promise<GameSnapshot>;
  publishLocation(session: AuthSession, input: PublishLocationInput): Promise<LocationSample>;
  visibleLocations(session: AuthSession, roomId: string): Promise<LocationSample[]>;
  triggerReveal(session: AuthSession, input: RoomScope): Promise<Reveal>;
  requestTag(session: AuthSession, input: TagRequestInput): Promise<Tag>;
  confirmTag(session: AuthSession, input: TagRef): Promise<Tag>;
  disputeTag(session: AuthSession, input: TagRef): Promise<Tag>;
  resolveDispute(session: AuthSession, input: ResolveDisputeInput): Promise<Tag>;
  jailbreak(session: AuthSession, input: JailbreakInput): Promise<Jailbreak>;
  pauseForSafety(session: AuthSession, input: RoomScope): Promise<GameSnapshot>;
  resume(session: AuthSession, input: RoomScope): Promise<GameSnapshot>;
  heartbeat(session: AuthSession, input: RoomScope): Promise<Membership>;
  disconnect(session: AuthSession, input: RoomScope): Promise<Membership>;
  reconnect(session: AuthSession, input: RoomScope): Promise<Membership>;
  expireTimer(session: AuthSession, input: ExpireTimerInput): Promise<GameSnapshot>;
  victory(session: AuthSession, roomId: string): Promise<Victory | null>;
  rematch(session: AuthSession, input: RematchInput): Promise<GameSnapshot>;
  listTags(session: AuthSession, roomId: string): Promise<Tag[]>;
  listJailbreaks(session: AuthSession, roomId: string): Promise<Jailbreak[]>;
  subscribe(
    session: AuthSession,
    roomId: string,
    onEvent: (event: GameEvent) => void,
  ): Promise<Unsubscribe>;
}

export interface AdapterContext {
  clock: Clock;
  config: SimulationConfig;
  log: (line: string) => void;
}

export interface AdapterFactory {
  create(context: AdapterContext): Promise<ManhuntBackend> | ManhuntBackend;
}

export type BackendFactory = (context: AdapterContext) => Promise<ManhuntBackend> | ManhuntBackend;
