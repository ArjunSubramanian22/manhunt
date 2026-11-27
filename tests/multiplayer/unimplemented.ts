import type { ManhuntBackend } from "./adapter";
import { fail } from "./errors";
import type {
  AssignRoleInput,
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
 * Compile-time checklist for the integrator. Every method throws until it is mapped.
 * `implements ManhuntBackend` fails typecheck when the contract grows.
 */
export class UnimplementedBackend implements ManhuntBackend {
  readonly clockControl = "wall" as const;

  authenticate(_input: AuthenticateInput): Promise<AuthSession> {
    return this.missing("authenticate");
  }
  createRoom(_session: AuthSession, _input: CreateRoomInput): Promise<Room> {
    return this.missing("createRoom");
  }
  joinRoom(_session: AuthSession, _input: JoinRoomInput): Promise<Membership> {
    return this.missing("joinRoom");
  }
  listMembers(_session: AuthSession, _roomId: string): Promise<Membership[]> {
    return this.missing("listMembers");
  }
  assignRole(_session: AuthSession, _input: AssignRoleInput): Promise<Membership> {
    return this.missing("assignRole");
  }
  startGame(_session: AuthSession, _input: StartGameInput): Promise<GameSnapshot> {
    return this.missing("startGame");
  }
  getSnapshot(_session: AuthSession, _roomId: string): Promise<GameSnapshot> {
    return this.missing("getSnapshot");
  }
  publishLocation(_session: AuthSession, _input: PublishLocationInput): Promise<LocationSample> {
    return this.missing("publishLocation");
  }
  visibleLocations(_session: AuthSession, _roomId: string): Promise<LocationSample[]> {
    return this.missing("visibleLocations");
  }
  triggerReveal(_session: AuthSession, _input: RoomScope): Promise<Reveal> {
    return this.missing("triggerReveal");
  }
  requestTag(_session: AuthSession, _input: TagRequestInput): Promise<Tag> {
    return this.missing("requestTag");
  }
  confirmTag(_session: AuthSession, _input: TagRef): Promise<Tag> {
    return this.missing("confirmTag");
  }
  disputeTag(_session: AuthSession, _input: TagRef): Promise<Tag> {
    return this.missing("disputeTag");
  }
  resolveDispute(_session: AuthSession, _input: ResolveDisputeInput): Promise<Tag> {
    return this.missing("resolveDispute");
  }
  jailbreak(_session: AuthSession, _input: JailbreakInput): Promise<Jailbreak> {
    return this.missing("jailbreak");
  }
  pauseForSafety(_session: AuthSession, _input: RoomScope): Promise<GameSnapshot> {
    return this.missing("pauseForSafety");
  }
  resume(_session: AuthSession, _input: RoomScope): Promise<GameSnapshot> {
    return this.missing("resume");
  }
  heartbeat(_session: AuthSession, _input: RoomScope): Promise<Membership> {
    return this.missing("heartbeat");
  }
  disconnect(_session: AuthSession, _input: RoomScope): Promise<Membership> {
    return this.missing("disconnect");
  }
  reconnect(_session: AuthSession, _input: RoomScope): Promise<Membership> {
    return this.missing("reconnect");
  }
  expireTimer(_session: AuthSession, _input: ExpireTimerInput): Promise<GameSnapshot> {
    return this.missing("expireTimer");
  }
  victory(_session: AuthSession, _roomId: string): Promise<Victory | null> {
    return this.missing("victory");
  }
  rematch(_session: AuthSession, _input: RematchInput): Promise<GameSnapshot> {
    return this.missing("rematch");
  }
  listTags(_session: AuthSession, _roomId: string): Promise<Tag[]> {
    return this.missing("listTags");
  }
  listJailbreaks(_session: AuthSession, _roomId: string): Promise<Jailbreak[]> {
    return this.missing("listJailbreaks");
  }
  subscribe(
    _session: AuthSession,
    _roomId: string,
    _onEvent: (event: GameEvent) => void,
  ): Promise<Unsubscribe> {
    return this.missing("subscribe");
  }

  private missing(method: string): never {
    fail(
      "unavailable",
      `ManhuntBackend.${method} is not connected. Implement AdapterFactory.create and map this operation onto the game API.`,
    );
  }
}

export function createUnimplementedBackend(): ManhuntBackend {
  return new UnimplementedBackend();
}
