import type { BackendFactory } from "../multiplayer/adapter";
import { expectError } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import { openRoom, publish, runSecurityScenario } from "./fixture";

export function runDuplicateTags(factory: BackendFactory): Promise<ScenarioResult> {
  return runSecurityScenario(
    "duplicate-tags",
    factory,
    async (io) => {
      const { room, host, runners } = await openRoom(io, 1, 1);
      const runner = runners[0];
      if (!runner) return;
      await publish(io, host, room.id, 0, 0);
      await publish(io, runner, room.id, 8, 0);
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, (_, index) =>
          io.backend.requestTag(
            host,
            { roomId: room.id, targetUserId: runner.userId, idempotencyKey: `dup-${index}` },
            ["conflict"],
          ),
        ),
      );
      const won = results.filter((result) => result.status === "fulfilled");
      const tags = await io.backend.listTags(host, room.id);
      io.assertions.check("parallel-requests-one-winner", won.length === 1, `${won.length}`);
      io.assertions.check("parallel-requests-one-row", tags.length === 1, `${tags.length}`);

      const tag = tags[0];
      if (!tag) return;
      const retry = await io.backend.requestTag(host, {
        roomId: room.id,
        targetUserId: runner.userId,
        idempotencyKey: tag.idempotencyKey,
      });
      const afterRetry = await io.backend.listTags(host, room.id);
      io.assertions.check("same-key-returns-the-same-tag", retry.id === tag.id && afterRetry.length === 1, retry.id);
      await expectError(io, "second-key-conflicts", "conflict", () =>
        io.backend.requestTag(
          host,
          { roomId: room.id, targetUserId: runner.userId, idempotencyKey: "another-key" },
          ["conflict"],
        ),
      );
    },
    ["A retry with the same idempotency key is the same tag. A second key while one is open conflicts."],
  );
}
