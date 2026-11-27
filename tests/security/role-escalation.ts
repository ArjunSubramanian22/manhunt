import type { BackendFactory } from "../multiplayer/adapter";
import { expectError } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import { openRoom, publish, runSecurityScenario } from "./fixture";

export function runRoleEscalation(factory: BackendFactory): Promise<ScenarioResult> {
  return runSecurityScenario(
    "role-escalation",
    factory,
    async (io) => {
      const { room, host, runners, outsider } = await openRoom(io, 1, 1, { start: false });
      const runner = runners[0];
      if (!runner) return;
      await expectError(io, "runner-cannot-assign-hunter", "forbidden", () =>
        io.backend.assignRole(runner, { roomId: room.id, userId: runner.userId, role: "hunter" }, ["forbidden"]),
      );
      await expectError(io, "runner-cannot-start", "forbidden", () =>
        io.backend.startGame(runner, { roomId: room.id }, ["forbidden"]),
      );
      await expectError(io, "runner-cannot-resolve-a-dispute", "forbidden", () =>
        io.backend.resolveDispute(runner, { roomId: room.id, tagId: "missing", decision: "upheld" }, ["forbidden"]),
      );
      await expectError(io, "runner-cannot-rematch", "forbidden", () =>
        io.backend.rematch(runner, { roomId: room.id }, ["forbidden"]),
      );
      await expectError(io, "outsider-cannot-start", "unauthorized", () =>
        io.backend.startGame(outsider, { roomId: room.id }, ["unauthorized"]),
      );

      await io.backend.startGame(host, { roomId: room.id });
      await publish(io, host, room.id, 0, 0);
      await publish(io, runner, room.id, 8, 0);
      await expectError(io, "runner-cannot-tag", "forbidden", () =>
        io.backend.requestTag(
          runner,
          { roomId: room.id, targetUserId: host.userId, idempotencyKey: "escalate" },
          ["forbidden"],
        ),
      );
      await expectError(io, "publish-cannot-impersonate", "forbidden", () =>
        io.backend.publishLocation(
          runner,
          {
            roomId: room.id,
            point: io.config.area.center,
            recordedAt: io.clock.now(),
            accuracyMeters: 5,
            claimedUserId: host.userId,
          },
          ["forbidden"],
        ),
      );
      await expectError(io, "tag-cannot-impersonate", "forbidden", () =>
        io.backend.requestTag(
          host,
          {
            roomId: room.id,
            targetUserId: runner.userId,
            idempotencyKey: "impersonate",
            claimedUserId: runner.userId,
          },
          ["forbidden"],
        ),
      );

      const extra = await io.backend.authenticate({
        clientId: "hunter-extra",
        displayName: "Extra hunter",
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      });
      const capped = await io.backend.createRoom(host, { caps: { hunters: 1, runners: 1 } });
      await io.backend.joinRoom(host, { code: capped.code, requestedRole: "hunter" });
      await expectError(io, "hunter-slot-cap", "conflict", () =>
        io.backend.joinRoom(extra, { code: capped.code, requestedRole: "hunter" }, ["conflict"]),
      );
    },
    ["Host and role checks happen before state checks, so a runner cannot discover a hidden success path."],
  );
}
