import type { BackendFactory } from "../multiplayer/adapter";
import { gameNightConfig } from "../multiplayer/config";
import { pointFromOffset } from "../multiplayer/gps";
import { now, withScenario, type ScenarioIO } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import type { AuthSession, GameRules, Room } from "../multiplayer/types";

export interface SecurityRoom {
  io: ScenarioIO;
  room: Room;
  host: AuthSession;
  hunters: AuthSession[];
  runners: AuthSession[];
  outsider: AuthSession;
}

export async function runSecurityScenario(
  name: string,
  factory: BackendFactory,
  fn: (io: ScenarioIO) => Promise<void>,
  notes: string[] = [],
  rules?: Partial<GameRules>,
): Promise<ScenarioResult> {
  const config = gameNightConfig({ clients: 2, hunters: 1, runners: 1 });
  config.profile = name;
  if (rules) config.rules = { ...config.rules, ...rules };
  return withScenario(name, config, factory, fn, notes);
}

export async function openRoom(
  io: ScenarioIO,
  hunters: number,
  runners: number,
  options?: { start?: boolean; rules?: Partial<GameRules> },
): Promise<SecurityRoom> {
  const rules = { ...io.config.rules, ...options?.rules, maxMembers: Math.max(io.config.rules.maxMembers, hunters + runners + 2) };
  const host = await auth(io, "hunter-1", "Hunter 1");
  const hunterSessions = [host];
  for (let index = 2; index <= hunters; index += 1) {
    hunterSessions.push(await auth(io, `hunter-${index}`, `Hunter ${index}`));
  }
  const runnerSessions: AuthSession[] = [];
  for (let index = 1; index <= runners; index += 1) {
    runnerSessions.push(await auth(io, `runner-${index}`, `Runner ${index}`));
  }
  const outsider = await auth(io, "outsider-1", "Outsider");
  const room = await io.backend.createRoom(host, {
    caps: { hunters, runners },
    rules,
  });
  for (const hunter of hunterSessions) {
    await io.backend.joinRoom(hunter, { code: room.code, requestedRole: "hunter" });
  }
  for (const runner of runnerSessions) {
    await io.backend.joinRoom(runner, { code: room.code, requestedRole: "runner" });
  }
  if (options?.start !== false) {
    await io.backend.startGame(host, { roomId: room.id });
  }
  return { io, room, host, hunters: hunterSessions, runners: runnerSessions, outsider };
}

export async function publish(
  io: ScenarioIO,
  session: AuthSession,
  roomId: string,
  eastMeters: number,
  northMeters = 0,
  recordedAt = now(io),
): Promise<void> {
  await io.backend.publishLocation(session, {
    roomId,
    point: pointFromOffset(io.config.area.center, eastMeters, northMeters),
    recordedAt,
    accuracyMeters: 5,
  });
}

async function auth(io: ScenarioIO, clientId: string, displayName: string): Promise<AuthSession> {
  return io.backend.authenticate({
    clientId,
    displayName,
    networkAddress: io.config.sharedNetwork,
    mode: io.config.auth.mode,
  });
}
