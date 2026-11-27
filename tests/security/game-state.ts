import type { BackendFactory } from "../multiplayer/adapter";
import { expectError } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import { openRoom, publish, runSecurityScenario } from "./fixture";

export function runGameStateManipulation(factory: BackendFactory): Promise<ScenarioResult> {
  return runSecurityScenario(
    "game-state-manipulation",
    factory,
    async (io) => {
      const { room, host, runners } = await openRoom(io, 1, 2);
      const runner = runners[0];
      const rescuer = runners[1];
      if (!runner || !rescuer) return;

      await expectError(io, "client-cannot-set-the-winner", "forbidden", () =>
        io.backend.expireTimer(host, { roomId: room.id, claimedWinner: "hunters" }, ["forbidden"]),
      );
      await expectError(io, "client-cannot-set-the-clock", "forbidden", () =>
        io.backend.startGame(host, { roomId: room.id, claimedEndsAt: 1 }, ["forbidden"]),
      );
      await expectError(io, "zero-duration-is-rejected", "invalid_argument", () =>
        io.backend.createRoom(host, { caps: { hunters: 1, runners: 1 }, rules: { durationMs: 0 } }, ["invalid_argument"]),
      );
      await expectError(io, "city-sized-tag-radius-is-rejected", "invalid_argument", () =>
        io.backend.createRoom(host, { caps: { hunters: 1, runners: 1 }, rules: { tagRadiusMeters: 10_000 } }, [
          "invalid_argument",
        ]),
      );
      await expectError(io, "start-is-once", "invalid_state", () =>
        io.backend.startGame(host, { roomId: room.id }, ["invalid_state"]),
      );
      await expectError(io, "early-expire-is-rejected", "invalid_state", () =>
        io.backend.expireTimer(runner, { roomId: room.id }, ["invalid_state"]),
      );
      await expectError(io, "rematch-while-live-is-rejected", "invalid_state", () =>
        io.backend.rematch(host, { roomId: room.id }, ["invalid_state"]),
      );
      await expectError(io, "roles-lock-after-start", "invalid_state", () =>
        io.backend.assignRole(host, { roomId: room.id, userId: runner.userId, role: "hunter" }, ["invalid_state"]),
      );

      await publish(io, host, room.id, 0, 0);
      await publish(io, runner, room.id, 8, 0);
      const paused = await io.backend.pauseForSafety(runner, { roomId: room.id });
      io.assertions.check("runner-can-pause-for-safety", paused.phase === "paused", paused.phase);
      await expectError(io, "tag-during-pause-is-rejected", "invalid_state", () =>
        io.backend.requestTag(
          host,
          { roomId: room.id, targetUserId: runner.userId, idempotencyKey: "paused" },
          ["invalid_state"],
        ),
      );
      await expectError(io, "publish-during-pause-is-rejected", "invalid_state", () =>
        io.backend.publishLocation(
          runner,
          { roomId: room.id, point: io.config.area.center, recordedAt: io.clock.now(), accuracyMeters: 5 },
          ["invalid_state"],
        ),
      );
      await expectError(io, "other-runner-cannot-resume", "forbidden", () =>
        io.backend.resume(rescuer, { roomId: room.id }, ["forbidden"]),
      );
      await io.backend.resume(host, { roomId: room.id });

      const tag = await io.backend.requestTag(host, {
        roomId: room.id,
        targetUserId: runner.userId,
        idempotencyKey: "state",
      });
      await expectError(io, "another-runner-cannot-confirm", "forbidden", () =>
        io.backend.confirmTag(rescuer, { roomId: room.id, tagId: tag.id }, ["forbidden"]),
      );
      await expectError(io, "hunter-cannot-dispute", "forbidden", () =>
        io.backend.disputeTag(host, { roomId: room.id, tagId: tag.id }, ["forbidden"]),
      );
      await io.backend.confirmTag(runner, { roomId: room.id, tagId: tag.id });
      await publish(io, runner, room.id, 0, 0);
      await publish(io, rescuer, room.id, 0, 8);
      await expectError(io, "hunter-cannot-jailbreak", "forbidden", () =>
        io.backend.jailbreak(host, { roomId: room.id, runnerUserId: runner.userId }, ["forbidden"]),
      );
      await expectError(io, "runner-cannot-jailbreak-self", "forbidden", () =>
        io.backend.jailbreak(runner, { roomId: room.id, runnerUserId: runner.userId }, ["forbidden"]),
      );

      const third = await io.backend.authenticate({
        clientId: "runner-extra",
        displayName: "Extra",
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      });
      const tiny = await io.backend.createRoom(host, {
        caps: { hunters: 1, runners: 1 },
        rules: { maxMembers: 2 },
      });
      await io.backend.joinRoom(host, { code: tiny.code, requestedRole: "hunter" });
      await io.backend.joinRoom(runner, { code: tiny.code, requestedRole: "runner" });
      await expectError(io, "member-cap", "conflict", () =>
        io.backend.joinRoom(third, { code: tiny.code, requestedRole: "runner" }, ["conflict"]),
      );
    },
    [
      "Clients cannot set the winner, the clock, or the phase.",
      "Safety pause freezes tags and location writes. Jailbreaks are runner-to-runner.",
    ],
  );
}
