import type { BackendFactory } from "../multiplayer/adapter";
import { expectError, passTime } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import { openRoom, publish, runSecurityScenario } from "./fixture";

export function runStaleGps(factory: BackendFactory): Promise<ScenarioResult> {
  return runSecurityScenario(
    "stale-gps",
    factory,
    async (io) => {
      const { room, host, runners } = await openRoom(io, 1, 1, {
        rules: { staleAfterMs: 5_000, maxAccuracyMeters: 25, maxClockSkewMs: 2_000 },
      });
      const runner = runners[0];
      if (!runner) return;
      const now = io.clock.now();
      await expectError(io, "old-fix-is-rejected", "stale_gps", () =>
        io.backend.publishLocation(
          runner,
          {
            roomId: room.id,
            point: io.config.area.center,
            recordedAt: now - 6_000,
            accuracyMeters: 5,
          },
          ["stale_gps"],
        ),
      );
      await expectError(io, "future-fix-is-rejected", "invalid_argument", () =>
        io.backend.publishLocation(
          runner,
          {
            roomId: room.id,
            point: io.config.area.center,
            recordedAt: now + 10_000,
            accuracyMeters: 5,
          },
          ["invalid_argument"],
        ),
      );
      await expectError(io, "poor-accuracy-is-rejected", "stale_gps", () =>
        io.backend.publishLocation(
          runner,
          {
            roomId: room.id,
            point: io.config.area.center,
            recordedAt: now,
            accuracyMeters: 80,
          },
          ["stale_gps"],
        ),
      );
      const visible = await io.backend.visibleLocations(runner, room.id);
      io.assertions.check("rejected-fixes-are-not-stored", visible.length === 0, `${visible.length}`);

      await publish(io, host, room.id, 0, 0);
      await publish(io, runner, room.id, 8, 0);
      await passTime(io, 5_001);
      await expectError(io, "tag-uses-server-time-not-a-cached-fix", "stale_gps", () =>
        io.backend.requestTag(
          host,
          { roomId: room.id, targetUserId: runner.userId, idempotencyKey: "stale-tag" },
          ["stale_gps"],
        ),
      );
      await publish(io, host, room.id, 0, 0);
      await publish(io, runner, room.id, 8, 0);
      const tag = await io.backend.requestTag(host, {
        roomId: room.id,
        targetUserId: runner.userId,
        idempotencyKey: "fresh-tag",
      });
      io.assertions.check("fresh-fix-can-tag", tag.status === "pending", tag.status);
    },
    ["The server timestamps the fix. A client cannot tag from a stale, future, or inaccurate sample."],
  );
}
