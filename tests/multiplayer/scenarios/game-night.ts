import type { BackendFactory } from "../adapter";
import { gameNightConfig, type ConfigOverrides } from "../config";
import { pointFromOffset } from "../gps";
import type { ScenarioResult } from "../report";
import { expectError, now, passTime, withScenario, type ScenarioIO } from "../scenario-kit";
import { ConcurrentSimulator, type SimulatedClient } from "../simulator";
import type { AuthSession } from "../types";

export function runGameNight(factory: BackendFactory, overrides: ConfigOverrides = {}): Promise<ScenarioResult> {
  const config = gameNightConfig(overrides);
  return withScenario(
    "game-night",
    config,
    factory,
    async (io) => {
      io.assertions.check(
        "roster-size",
        io.config.hunters >= 1 && io.config.runners >= 7,
        `${io.config.hunters} hunters and ${io.config.runners} runners`,
      );
      if (io.config.hunters < 1 || io.config.runners < 7) return;

      const sim = new ConcurrentSimulator(io);
      await sim.authenticateAll();
      const sessions = sim.clients.map((client) => client.session?.userId).filter((id) => id !== undefined);
      const tokens = new Set(sim.clients.map((client) => client.session?.accessToken));
      io.assertions.check("independent-users", new Set(sessions).size === io.config.clients, `${sessions.length} sessions`);
      io.assertions.check("independent-tokens", tokens.size === io.config.clients, `${tokens.size} tokens`);
      io.assertions.check("no-auth-failures", io.authFailures.length === 0, `${io.authFailures.length}`);

      await sim.openRoom();
      const roomId = required(sim.room).id;
      const settled = await sim.joinAll();
      const rejected = settled.filter((result) => result.status === "rejected");
      const simultaneous = io.config.intervals.joinStaggerMs === 0;
      io.assertions.check(
        simultaneous ? "simultaneous-room-joins" : "staggered-room-joins",
        rejected.length === 0 && settled.length === io.config.clients,
        rejected.length === 0
          ? `${settled.length} joins, stagger ${io.config.intervals.joinStaggerMs} ms`
          : `${rejected.length} joins failed`,
      );

      const host = sim.host();
      const hunter = sim.hunters()[0];
      const runners = sim.runners();
      if (!hunter || runners.length < 7) return;
      const joined = await host.snapshot();
      const hunterCount = joined.members.filter((member) => member.role === "hunter").length;
      const runnerCount = joined.members.filter((member) => member.role === "runner").length;
      const memberIds = new Set(joined.members.map((member) => member.userId));
      io.assertions.check("role-split", hunterCount === io.config.hunters && runnerCount === io.config.runners, `${hunterCount} hunters, ${runnerCount} runners`);
      io.assertions.check("unique-memberships", memberIds.size === joined.members.length, `${memberIds.size}`);

      await io.backend.startGame(session(host), { roomId });
      await sim.runTicks("move");
      await host.reveal();
      const revealed = await host.snapshot();
      io.assertions.check("periodic-reveals", revealed.revealCount >= 1, `${revealed.revealCount} reveals`);

      const runner = runners[0];
      const runnerView = await io.backend.visibleLocations(session(required(runner)), roomId);
      io.assertions.check(
        "runners-cannot-see-other-live-positions",
        runnerView.length === 1 && runnerView[0]?.userId === session(required(runner)).userId,
        `${runnerView.length} visible samples`,
      );
      const beforeMove = (await io.backend.visibleLocations(session(hunter), roomId)).find(
        (sample) => sample.userId === session(required(runner)).userId,
      );
      await required(runner).publish(pointFromOffset(io.config.area.center, 40, 25));
      const afterMove = (await io.backend.visibleLocations(session(hunter), roomId)).find(
        (sample) => sample.userId === session(required(runner)).userId,
      );
      io.assertions.check(
        "hunters-see-the-reveal-not-the-live-fix",
        Boolean(beforeMove) &&
          beforeMove?.visibility === "reveal" &&
          afterMove?.point.lat === beforeMove?.point.lat &&
          afterMove?.point.lng === beforeMove?.point.lng,
        beforeMove ? "reveal sample held still" : "runner was missing from the reveal",
      );

      await place(io, hunter, required(runner), 100);
      await expectError(io, "tag-out-of-range", "out_of_range", () =>
        hunter.requestTag(session(required(runner)).userId, ["out_of_range"]),
      );

      await place(io, hunter, required(runner), 8);
      const confirmed = await required(runner).confirm((await hunter.requestTag(session(required(runner)).userId)).id);
      io.assertions.check(
        "tag-confirmed",
        confirmed.status === "confirmed" && confirmed.distanceMeters < io.config.rules.tagRadiusMeters,
        `${confirmed.status}, ${confirmed.distanceMeters.toFixed(2)} m`,
      );
      io.assertions.check("runner-jailed", (await memberJailed(required(runner), session(required(runner)).userId)) === true, "jailed");

      const disputedRunner = required(runners[1]);
      await place(io, hunter, disputedRunner, 8);
      const pending = await hunter.requestTag(session(disputedRunner).userId);
      const disputed = await disputedRunner.dispute(pending.id);
      const upheld = await io.backend.resolveDispute(session(host), {
        roomId,
        tagId: pending.id,
        decision: "upheld",
      });
      io.assertions.check("tag-disputed", disputed.status === "disputed", disputed.status);
      io.assertions.check("dispute-upheld", upheld.status === "rejected", upheld.status);
      io.assertions.check(
        "upheld-runner-stays-free",
        (await memberJailed(disputedRunner, session(disputedRunner).userId)) === false,
        "free",
      );

      const deniedRunner = required(runners[2]);
      await place(io, hunter, deniedRunner, 8);
      const deniedTag = await deniedRunner.confirm((await hunter.requestTag(session(deniedRunner).userId)).id);
      await deniedRunner.dispute(deniedTag.id);
      const denied = await io.backend.resolveDispute(session(host), {
        roomId,
        tagId: deniedTag.id,
        decision: "denied",
      });
      io.assertions.check("dispute-denied", denied.status === "confirmed", denied.status);
      io.assertions.check(
        "denied-runner-stays-jailed",
        (await memberJailed(deniedRunner, session(deniedRunner).userId)) === true,
        "jailed",
      );

      const jailedRunner = required(runners[3]);
      const rescuer = required(runners[4]);
      await place(io, hunter, jailedRunner, 8);
      await jailedRunner.confirm((await hunter.requestTag(session(jailedRunner).userId)).id);
      await publish(io, jailedRunner, 0, 0);
      await publish(io, rescuer, 0, 8);
      const rescue = await io.backend.jailbreak(session(rescuer), {
        roomId,
        runnerUserId: session(jailedRunner).userId,
      });
      io.assertions.check("jailbreak", rescue.distanceMeters < io.config.rules.jailbreakRadiusMeters, `${rescue.distanceMeters.toFixed(2)} m`);
      io.assertions.check(
        "jailbreak-frees-runner",
        (await memberJailed(jailedRunner, session(jailedRunner).userId)) === false,
        "free",
      );

      const dropped = required(runners[5]);
      const membershipId = required(dropped.membership).id;
      const disconnected = await dropped.disconnect();
      io.assertions.check(
        "explicit-disconnect",
        disconnected.connection === "disconnected" && disconnected.disconnectReason === "explicit",
        disconnected.connection,
      );
      await expectError(io, "cannot-tag-a-disconnected-runner", "invalid_state", () =>
        hunter.requestTag(session(dropped).userId, ["invalid_state"]),
      );
      const reconnected = await dropped.reconnect();
      io.assertions.check(
        "reconnect-keeps-membership",
        reconnected.id === membershipId && reconnected.connection === "connected",
        reconnected.id,
      );

      const idle = required(runners[6]);
      await passTime(io, io.config.rules.presenceTimeoutMs + 1);
      for (const client of sim.clients) {
        if (client === idle || !client.session) continue;
        await client.heartbeat();
      }
      const idleMember = (await host.snapshot()).members.find((member) => member.userId === session(idle).userId);
      io.assertions.check(
        "presence-timeout",
        idleMember?.connection === "disconnected" && idleMember.disconnectReason === "timeout",
        idleMember?.disconnectReason ?? "missing",
      );
      await idle.reconnect();

      const tagsBeforePause = (await io.backend.listTags(session(host), roomId)).length;
      const paused = await disputedRunner.pause();
      const frozen = paused.remainingMs;
      await expectError(io, "tag-blocked-during-safety-pause", "invalid_state", () =>
        hunter.requestTag(session(disputedRunner).userId, ["invalid_state"]),
      );
      const tagsDuringPause = (await io.backend.listTags(session(host), roomId)).length;
      io.assertions.check("pause-does-not-create-a-tag", tagsDuringPause === tagsBeforePause, `${tagsDuringPause}`);
      await passTime(io, frozen + 60_000);
      const frozenSnap = await host.snapshot();
      io.assertions.check(
        "timer-frozen-while-paused",
        frozenSnap.phase === "paused" && frozenSnap.victory === null && frozenSnap.remainingMs === frozen,
        `phase ${frozenSnap.phase}, remaining ${frozenSnap.remainingMs}`,
      );
      await expectError(io, "unrelated-runner-cannot-resume", "forbidden", () =>
        io.backend.resume(session(rescuer), { roomId }, ["forbidden"]),
      );
      const resumed = await host.resume();
      io.assertions.check(
        "host-can-resume",
        resumed.phase === "live" && resumed.remainingMs === frozen,
        `remaining ${resumed.remainingMs}`,
      );
      await disputedRunner.pause();
      const pauserResumed = await disputedRunner.resume();
      io.assertions.check("pauser-can-resume", pauserResumed.phase === "live", pauserResumed.phase);

      const beforeExpire = await host.snapshot();
      const freeRunners = beforeExpire.members.filter((member) => member.role === "runner" && !member.jailed);
      io.assertions.check("a-free-runner-remains", freeRunners.length > 0, `${freeRunners.length} free`);
      await passTime(io, beforeExpire.remainingMs);
      const expired = await io.backend.expireTimer(session(host), { roomId });
      io.assertions.check(
        "runners-win-on-timer",
        expired.phase === "ended" && expired.victory?.winner === "runners" && expired.victory.reason === "timer_expired",
        expired.victory ? `${expired.victory.winner} by ${expired.victory.reason}` : "no victory",
      );

      const rematch = await io.backend.rematch(session(host), { roomId });
      const cleared = await io.backend.listTags(session(host), roomId);
      io.assertions.check(
        "rematch-returns-to-lobby",
        rematch.phase === "lobby" && rematch.round === 2 && rematch.victory === null && cleared.length === 0,
        `round ${rematch.round}`,
      );
      io.assertions.check(
        "rematch-clears-jail",
        rematch.members.every((member) => !member.jailed),
        "all free",
      );

      await io.backend.startGame(session(host), { roomId });
      await expectError(io, "timer-cannot-be-expired-early", "invalid_state", () =>
        io.backend.expireTimer(session(host), { roomId }, ["invalid_state"]),
      );
      const last = required(runners[runners.length - 1]);
      for (const runnerClient of runners) {
        if (runnerClient === last) continue;
        await jail(io, hunter, runnerClient);
      }
      const blocked = await host.snapshot();
      io.assertions.check("hunters-have-not-won-yet", blocked.victory === null && blocked.phase === "live", blocked.phase);
      await last.disconnect();
      const whileGone = await host.snapshot();
      io.assertions.check(
        "disconnected-free-runner-blocks-hunter-victory",
        whileGone.victory === null,
        whileGone.victory?.winner ?? "still live",
      );
      await last.reconnect();
      await jail(io, hunter, last);
      const huntersWin = await host.snapshot();
      io.assertions.check(
        "hunters-win-when-every-runner-is-jailed",
        huntersWin.phase === "ended" &&
          huntersWin.victory?.winner === "hunters" &&
          huntersWin.victory.reason === "all_runners_jailed",
        huntersWin.victory ? huntersWin.victory.reason : "no victory",
      );

      const third = await io.backend.rematch(session(host), { roomId });
      io.assertions.check("rematch-after-either-victory", third.round === 3 && third.phase === "lobby", `round ${third.round}`);
      await expectError(io, "rematch-requires-a-finished-game", "invalid_state", () =>
        io.backend.rematch(session(host), { roomId }, ["invalid_state"]),
      );
    },
    [
      "30 independent sessions, 5 hunters and 25 runners, joins fired together.",
      "Covers movement, reveals, tag confirm, dispute, jailbreak, safety pause, disconnect, presence timeout, timer expiry, both victories, and rematch.",
    ],
  );
}

async function place(io: ScenarioIO, hunter: SimulatedClient, runner: SimulatedClient, eastMeters: number): Promise<void> {
  await publish(io, hunter, eastMeters === 0 ? 0 : 0, 0);
  await publish(io, runner, eastMeters, 0);
}

async function publish(io: ScenarioIO, client: SimulatedClient, eastMeters: number, northMeters: number): Promise<void> {
  const at = now(io);
  await io.backend.publishLocation(session(client), {
    roomId: required(client.membership).roomId,
    point: pointFromOffset(io.config.area.center, eastMeters, northMeters),
    recordedAt: at,
    accuracyMeters: 5,
  });
}

async function jail(io: ScenarioIO, hunter: SimulatedClient, runner: SimulatedClient): Promise<void> {
  await place(io, hunter, runner, 8);
  const tag = await hunter.requestTag(session(runner).userId);
  await runner.confirm(tag.id);
}

async function memberJailed(client: SimulatedClient, userId: string): Promise<boolean> {
  const snapshot = await client.snapshot();
  return snapshot.members.find((member) => member.userId === userId)?.jailed === true;
}

function session(client: SimulatedClient): AuthSession {
  if (!client.session) throw new Error(`${client.spec.clientId} has no session`);
  return client.session;
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing required value");
  return value;
}
