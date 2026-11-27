import type { ErrorCode } from "./errors";

export type Role = "hunter" | "runner";
export type Phase = "lobby" | "live" | "paused" | "ended";
export type Connection = "connected" | "disconnected";
export type DisconnectReason = "explicit" | "timeout";
export type TagStatus = "pending" | "confirmed" | "disputed" | "rejected";
export type DisputeDecision = "upheld" | "denied";
export type Winner = "hunters" | "runners";
export type VictoryReason = "all_runners_jailed" | "timer_expired";
export type LocationVisibility = "self" | "reveal" | "jailed";
export type AuthMode = "anonymous" | "preprovisioned";
export type ClockControl = "injected" | "wall";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GameRules {
  durationMs: number;
  tagRadiusMeters: number;
  jailbreakRadiusMeters: number;
  staleAfterMs: number;
  maxAccuracyMeters: number;
  revealPeriodMs: number;
  disputeWindowMs: number;
  presenceTimeoutMs: number;
  tagConfirmMode: "runner" | "authoritative";
  maxMembers: number;
  maxClockSkewMs: number;
}

export interface RosterCaps {
  hunters: number;
  runners: number;
}

export interface AuthSession {
  userId: string;
  clientId: string;
  displayName: string;
  accessToken: string;
  refreshToken: string;
  anonymous: boolean;
  networkAddress: string;
}

export interface AuthenticateInput {
  clientId: string;
  displayName: string;
  /** Public IP shared by clients behind the same NAT. Rate limits apply per address. */
  networkAddress: string;
  /**
   * "anonymous" must create a new anonymous user.
   * "preprovisioned" must sign in an existing test user and must not call anonymous sign-in.
   */
  mode: AuthMode;
  /** When set, resume this user. Must not create another anonymous user. */
  refreshToken?: string;
}

export interface Room {
  id: string;
  code: string;
  hostUserId: string;
  phase: Phase;
  round: number;
  caps: RosterCaps;
  rules: GameRules;
}

export interface CreateRoomInput {
  caps: RosterCaps;
  rules?: Partial<GameRules>;
}

export interface JoinRoomInput {
  code: string;
  requestedRole: Role;
}

export interface Membership {
  id: string;
  roomId: string;
  userId: string;
  clientId: string;
  displayName: string;
  role: Role;
  connection: Connection;
  disconnectReason: DisconnectReason | null;
  jailed: boolean;
  lastSeenAt: number;
}

export interface AssignRoleInput {
  roomId: string;
  userId: string;
  role: Role;
}

export interface StartGameInput {
  roomId: string;
  /** Hostile probe. A correct adapter rejects this. */
  claimedWinner?: Winner;
  /** Hostile probe. A correct adapter rejects this. */
  claimedEndsAt?: number;
}

export interface MemberSummary {
  membershipId: string;
  userId: string;
  clientId: string;
  displayName: string;
  role: Role;
  connection: Connection;
  disconnectReason: DisconnectReason | null;
  jailed: boolean;
  lastSeenAt: number;
}

export interface Victory {
  winner: Winner;
  reason: VictoryReason;
  at: number;
}

export interface PauseState {
  byUserId: string;
  at: number;
}

export interface GameSnapshot {
  roomId: string;
  code: string;
  hostUserId: string;
  phase: Phase;
  round: number;
  remainingMs: number;
  rules: GameRules;
  caps: RosterCaps;
  members: MemberSummary[];
  pause: PauseState | null;
  victory: Victory | null;
  revealCount: number;
  lastRevealAt: number | null;
}

export interface PublishLocationInput {
  roomId: string;
  point: GeoPoint;
  recordedAt: number;
  accuracyMeters: number;
  /** Hostile probe. Reject when it does not match the authenticated user. */
  claimedUserId?: string;
}

export interface LocationSample {
  userId: string;
  point: GeoPoint;
  recordedAt: number;
  accuracyMeters: number;
  visibility: LocationVisibility;
  revealId?: string;
}

export interface RoomScope {
  roomId: string;
}

export interface Reveal {
  id: string;
  roomId: string;
  at: number;
  samples: LocationSample[];
}

export interface TagRequestInput {
  roomId: string;
  targetUserId: string;
  idempotencyKey: string;
  claimedUserId?: string;
}

export interface Tag {
  id: string;
  roomId: string;
  round: number;
  hunterUserId: string;
  runnerUserId: string;
  status: TagStatus;
  idempotencyKey: string;
  requestedAt: number;
  distanceMeters: number;
  confirmedAt?: number;
  disputedAt?: number;
  resolvedAt?: number;
  resolution?: DisputeDecision;
}

export interface TagRef {
  roomId: string;
  tagId: string;
}

export interface ResolveDisputeInput {
  roomId: string;
  tagId: string;
  decision: DisputeDecision;
}

export interface JailbreakInput {
  roomId: string;
  runnerUserId: string;
}

export interface Jailbreak {
  id: string;
  roomId: string;
  round: number;
  rescuerUserId: string;
  runnerUserId: string;
  at: number;
  distanceMeters: number;
}

export interface ExpireTimerInput {
  roomId: string;
  claimedWinner?: Winner;
}

export interface RematchInput {
  roomId: string;
  claimedWinner?: Winner;
}

export type GameEvent =
  | { type: "phase"; phase: Phase; at: number }
  | { type: "victory"; victory: Victory }
  | { type: "tag"; tag: Tag }
  | { type: "jailbreak"; jailbreak: Jailbreak }
  | { type: "reveal"; revealId: string; at: number; samples: LocationSample[] }
  | { type: "location"; sample: LocationSample }
  | {
      type: "member";
      membershipId: string;
      userId: string;
      connection: Connection;
    };

export type Unsubscribe = () => void;

export interface AuthFailure {
  clientId: string;
  code: ErrorCode | "unavailable";
  message: string;
  retryAfterMs?: number;
  atMs: number;
}
