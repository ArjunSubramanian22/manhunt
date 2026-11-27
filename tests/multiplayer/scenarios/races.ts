import type { BackendFactory } from "../adapter";
import { gameNightConfig, stressConfig, type ConfigOverrides } from "../config";
import { pointFromOffset } from "../gps";
import type { ScenarioResult } from "../report";
import { isManhuntError } from "../errors";
import { now, passTime, withScenario, type ScenarioIO } from "../scenario-kit";
import { ConcurrentSimulator } from "../simulator";
import type { AuthSession, Room } from "../types";

const PARALLEL = 8;

export async function runRaceScenarios(
  factory: BackendFactory,
  overrides: ConfigOverrides = {},
): Promise<ScenarioResult[]> {
  return [
    await runJoinBurst(factory, gameNightConfig(overrides), "race-joins-30"),
    await runJoinBurst(factory, stressConfig(overrides), "race-joins-50"),
    await runSameUserJoin(factory),
    await runDuplicateTag(factory),
    await runParallelConfirm(factory),
    await runParallelJailbreak(factory),
    await runPauseVersusTag(factory),
    await runParallelReconnect(factory),
    await runParallelExpire(factory),
    await runParallelRematch(factory),
  ];
}

function runJoinBurst(
  factory: BackendFactory,
  config: ReturnType<typeof gameNightConfig>,
  name: string,
): Promise<ScenarioResult> {
  config.profile = name;
  config.intervals = { ...config.intervals, joinStaggerMs: 0, authStaggerMs: 0 };
  return withScenario(
    name,
    config,
    factory,
    async (io) => {
      const sim = new ConcurrentSimulator(io);
      await sim.authenticateAll();
      await sim.openRoom();
      const started = performance.now();
      const settled = await sim.joinAll();
      const elapsed = performance.now() - started;
      const rejected = settled.filter((result) => result.status === "rejected");
      io.assertions.check("all-joins-succeed", rejected.length === 0, `${rejected.length} rejected in ${elapsed.toFixed(0)} ms`);
      const snapshot = await sim.host().snapshot();
      const ids = new Set(snapshot.members.map((member) => member.userId));
      const memberships = new Set(snapshot.members.map((member) => member.membershipId));
      io.assertions.check("member-count", snapshot.members.length === io.config.clients, `${snapshot.members.length}`);
      io.assertions.check("unique-users", ids.size === snapshot.members.length, `${ids.size}`);
      io.assertions.check("unique-memberships", memberships.size === snapshot.members.length, `${memberships.size}`);
      const hunters = snapshot.members.filter((member) => member.role === "hunter").length;
      const runners = snapshot.members.filter((member) => member.role === "runner").length;
      io.assertions.check(
        "role-caps-under-concurrency",
        hunters === io.config.hunters && runners === io.config.runners,
        `${hunters} hunters, ${runners} runners`,
      );
    },
    ["Every join promise is created before the first one is awaited."],
  );
}

function runSameUserJoin(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario("race-same-user-join", duelConfig(), factory, async (io) => {
    const { hunter, room } = await cast(io, 1, 1, false);
    const [left, right] = await Promise.all([
      io.backend.joinRoom(hunter, { code: room.code, requestedRole: "hunter" }),
      io.backend.joinRoom(hunter, { code: room.code, requestedRole: "hunter" }),
    ]);
    const members = await io.backend.listMembers(hunter, room.id);
    io.assertions.check("same-membership-id", left.id === right.id, `${left.id} / ${right.id}`);
    io.assertions.check("one-row", members.length === 1, `${members.length}`);
  });
}

function runDuplicateTag(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario("race-duplicate-tags", duelConfig(), factory, async (io) => {
    const { hunter, runners, room } = await cast(io, 1, 1);
    const runner = need(runners[0], "runner");
    await startAndPlace(io, hunter, runner, room);
    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL }, (_, index) =>
        io.backend.requestTag(
          hunter,
          { roomId: room.id, targetUserId: runner.userId, idempotencyKey: `race-${index}` },
          ["conflict"],
        ),
      ),
    );
    const won = results.filter((result) => result.status === "fulfilled");
    const tags = await io.backend.listTags(hunter, room.id);
    io.assertions.check("exactly-one-tag-wins", won.length === 1, `${won.length} succeeded`);
    io.assertions.check("exactly-one-tag-row", tags.length === 1, `${tags.length}`);
  });
}

function runParallelConfirm(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario("race-parallel-confirm", duelConfig(), factory, async (io) => {
    const { hunter, runners, room } = await cast(io, 1, 1);
    const runner = need(runners[0], "runner");
    await startAndPlace(io, hunter, runner, room);
    const tag = await io.backend.requestTag(hunter, {
      roomId: room.id,
      targetUserId: runner.userId,
      idempotencyKey: "once",
    });
    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL }, () => io.backend.confirmTag(runner, { roomId: room.id, tagId: tag.id })),
    );
    const ids = results
      .filter((result) => result.status === "fulfilled")
      .map((result) => (result.status === "fulfilled" ? result.value.id : ""));
    const snapshot = await io.backend.getSnapshot(hunter, room.id);
    const tags = await io.backend.listTags(hunter, room.id);
    io.assertions.check("confirms-agree", results.every((result) => result.status === "fulfilled"), `${ids.length}`);
    io.assertions.check("single-tag-id", new Set(ids).size === 1 && ids[0] === tag.id, ids.join(","));
    io.assertions.check("jailed-once", snapshot.members.find((member) => member.userId === runner.userId)?.jailed === true, "jailed");
    io.assertions.check("still-one-row", tags.length === 1 && tags[0]?.status === "confirmed", `${tags.length}`);
  });
}

function runParallelJailbreak(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario("race-parallel-jailbreak", duelConfig({ runners: 2 }), factory, async (io) => {
    const { hunter, runners, room } = await cast(io, 1, 2);
    const jailed = need(runners[0], "jailed");
    const rescuer = need(runners[1], "rescuer");
    await io.backend.startGame(hunter, { roomId: room.id });
    await publishPair(io, room.id, hunter, jailed, 8);
    await jailedConfirm(io, hunter, jailed, room.id);
    await publishAt(io, room.id, jailed, 0, 0);
    await publishAt(io, room.id, rescuer, 0, 8);
    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL }, () =>
        io.backend.jailbreak(rescuer, { roomId: room.id, runnerUserId: jailed.userId }, ["invalid_state"]),
      ),
    );
    const won = results.filter((result) => result.status === "fulfilled");
    const records = await io.backend.listJailbreaks(hunter, room.id);
    const snapshot = await io.backend.getSnapshot(hunter, room.id);
    io.assertions.check("one-jailbreak-wins", won.length === 1, `${won.length}`);
    io.assertions.check("one-jailbreak-row", records.length === 1, `${records.length}`);
    io.assertions.check(
      "runner-is-free",
      snapshot.members.find((member) => member.userId === jailed.userId)?.jailed === false,
      "free",
    );
  });
}

function runPauseVersusTag(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario("race-pause-versus-tag", duelConfig(), factory, async (io) => {
    const { hunter, runners, room } = await cast(io, 1, 1);
    const runner = need(runners[0], "runner");
    await startAndPlace(io, hunter, runner, room);
    const tagAttempt = io.backend.requestTag(
      hunter,
      { roomId: room.id, targetUserId: runner.userId, idempotencyKey: "pause-race" },
      ["invalid_state"],
    );
    const pauseAttempt = io.backend.pauseForSafety(runner, { roomId: room.id });
    const [tagResult, pauseResult] = await Promise.allSettled([tagAttempt, pauseAttempt]);
    const snapshot = await io.backend.getSnapshot(hunter, room.id);
    const tags = await io.backend.listTags(hunter, room.id);
    io.assertions.check("pause-lands", pauseResult.status === "fulfilled" && snapshot.phase === "paused", snapshot.phase);
    const pauseAt = pauseResult.status === "fulfilled" ? pauseResult.value.pause?.at ?? 0 : 0;
    const tagOk =
      tags.length === 0 ||
      (tags.length === 1 && tags[0] !== undefined && tags[0].requestedAt <= pauseAt && tagResult.status === "fulfilled");
    io.assertions.check("no-tag-created-after-pause", tagOk, `${tags.length} tags`);
    if (tagResult.status === "rejected") {
      await expectSettled(io, "rejected-tag-is-invalid-state", tagResult, "invalid_state");
    } else {
      io.assertions.check("tag-won-the-race", tagResult.status === "fulfilled", "tag committed first");
    }
  });
}

function runParallelReconnect(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario("race-reconnect", duelConfig(), factory, async (io) => {
    const { hunter, runners, room } = await cast(io, 1, 1);
    const runner = need(runners[0], "runner");
    await io.backend.startGame(hunter, { roomId: room.id });
    const disconnected = await io.backend.disconnect(runner, { roomId: room.id });
    const results = await Promise.all(
      Array.from({ length: PARALLEL }, () => io.backend.reconnect(runner, { roomId: room.id })),
    );
    const members = await io.backend.listMembers(hunter, room.id);
    io.assertions.check(
      "reconnect-is-idempotent",
      results.every((membership) => membership.id === disconnected.id && membership.connection === "connected"),
      results[0]?.id ?? "missing",
    );
    io.assertions.check("roster-not-duplicated", members.length === 2, `${members.length}`);
  });
}

function runParallelExpire(factory: BackendFactory): Promise<ScenarioResult> {
  const config = duelConfig();
  config.rules = { ...config.rules, durationMs: 5_000 };
  return withScenario("race-timer-expire", config, factory, async (io) => {
    const { hunter, room } = await cast(io, 1, 1);
    await io.backend.startGame(hunter, { roomId: room.id });
    const live = await io.backend.getSnapshot(hunter, room.id);
    await passTime(io, live.remainingMs);
    const results = await Promise.all(
      Array.from({ length: PARALLEL }, () => io.backend.expireTimer(hunter, { roomId: room.id })),
    );
    io.assertions.check(
      "one-victory",
      results.every(
        (snapshot) =>
          snapshot.phase === "ended" &&
          snapshot.victory?.winner === "runners" &&
          snapshot.victory.reason === "timer_expired" &&
          snapshot.victory.at === results[0]?.victory?.at,
      ),
      results[0]?.victory?.reason ?? "missing",
    );
  });
}

function runParallelRematch(factory: BackendFactory): Promise<ScenarioResult> {
  const config = duelConfig();
  config.rules = { ...config.rules, durationMs: 5_000 };
  return withScenario("race-rematch", config, factory, async (io) => {
    const { hunter, room } = await cast(io, 1, 1);
    await io.backend.startGame(hunter, { roomId: room.id });
    const live = await io.backend.getSnapshot(hunter, room.id);
    await passTime(io, live.remainingMs);
    await io.backend.expireTimer(hunter, { roomId: room.id });
    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL }, () => io.backend.rematch(hunter, { roomId: room.id }, ["invalid_state"])),
    );
    const won = results.filter((result) => result.status === "fulfilled");
    const snapshot = await io.backend.getSnapshot(hunter, room.id);
    io.assertions.check("one-rematch-wins", won.length === 1, `${won.length}`);
    io.assertions.check("round-advances-once", snapshot.round === 2 && snapshot.phase === "lobby", `round ${snapshot.round} ${snapshot.phase}`);
  });
}

function duelConfig(roster: { runners?: number } = {}): ReturnType<typeof gameNightConfig> {
  const runners = roster.runners ?? 1;
  const config = gameNightConfig({ clients: 1 + runners, hunters: 1, runners });
  config.profile = "race";
  config.rules = { ...config.rules, maxMembers: Math.max(config.rules.maxMembers, 1 + runners) };
  return config;
}

async function cast(
  io: ScenarioIO,
  hunters: number,
  runners: number,
  join = true,
): Promise<{ hunter: AuthSession; runners: AuthSession[]; room: Room }> {
  const hunter = await io.backend.authenticate({
    clientId: "hunter-1",
    displayName: "Hunter 1",
    networkAddress: io.config.sharedNetwork,
    mode: io.config.auth.mode,
  });
  const runnerSessions: AuthSession[] = [];
  for (let index = 1; index <= runners; index += 1) {
    runnerSessions.push(
      await io.backend.authenticate({
        clientId: `runner-${index}`,
        displayName: `Runner ${index}`,
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      }),
    );
  }
  const room = await io.backend.createRoom(hunter, {
    caps: { hunters, runners },
    rules: io.config.rules,
  });
  if (join) {
    await io.backend.joinRoom(hunter, { code: room.code, requestedRole: "hunter" });
    for (const runner of runnerSessions) {
      await io.backend.joinRoom(runner, { code: room.code, requestedRole: "runner" });
    }
  }
  return { hunter, runners: runnerSessions, room };
}

async function startAndPlace(io: ScenarioIO, hunter: AuthSession, runner: AuthSession, room: Room): Promise<void> {
  await io.backend.startGame(hunter, { roomId: room.id });
  await publishPair(io, room.id, hunter, runner, 8);
}

async function publishPair(
  io: ScenarioIO,
  roomId: string,
  hunter: AuthSession,
  runner: AuthSession,
  eastMeters: number,
): Promise<void> {
  await publishAt(io, roomId, hunter, 0, 0);
  await publishAt(io, roomId, runner, eastMeters, 0);
}

async function publishAt(
  io: ScenarioIO,
  roomId: string,
  session: AuthSession,
  eastMeters: number,
  northMeters: number,
): Promise<void> {
  await io.backend.publishLocation(session, {
    roomId,
    point: pointFromOffset(io.config.area.center, eastMeters, northMeters),
    recordedAt: now(io),
    accuracyMeters: 5,
  });
}

async function jailedConfirm(io: ScenarioIO, hunter: AuthSession, runner: AuthSession, roomId: string): Promise<void> {
  const tag = await io.backend.requestTag(hunter, {
    roomId,
    targetUserId: runner.userId,
    idempotencyKey: `jail-${runner.userId}`,
  });
  await io.backend.confirmTag(runner, { roomId, tagId: tag.id });
}

function need<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`);
  return value;
}

async function expectSettled(
  io: ScenarioIO,
  name: string,
  result: PromiseSettledResult<unknown>,
  code: "invalid_state",
): Promise<void> {
  if (result.status === "fulfilled") {
    io.assertions.check(name, false, "call succeeded");
    return;
  }
  if (isManhuntError(result.reason) && result.reason.code === code) {
    io.assertions.check(name, true, result.reason.message);
    return;
  }
  io.assertions.check(name, false, result.reason instanceof Error ? result.reason.message : String(result.reason));
}
