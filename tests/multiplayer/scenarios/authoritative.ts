import type { BackendFactory } from "../adapter";
import { gameNightConfig } from "../config";
import { pointFromOffset } from "../gps";
import type { ScenarioResult } from "../report";
import { expectError, now, withScenario } from "../scenario-kit";

export function runAuthoritativeTag(factory: BackendFactory): Promise<ScenarioResult> {
  const config = gameNightConfig({ clients: 3, hunters: 1, runners: 2 });
  config.profile = "authoritative-tag";
  config.rules = { ...config.rules, tagConfirmMode: "authoritative", maxMembers: 3 };
  return withScenario(
    "authoritative-tag",
    config,
    factory,
    async (io) => {
      const hunter = await io.backend.authenticate({
        clientId: "hunter-1",
        displayName: "Hunter 1",
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      });
      const runner = await io.backend.authenticate({
        clientId: "runner-1",
        displayName: "Runner 1",
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      });
      const other = await io.backend.authenticate({
        clientId: "runner-2",
        displayName: "Runner 2",
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      });
      const room = await io.backend.createRoom(hunter, {
        caps: { hunters: 1, runners: 2 },
        rules: io.config.rules,
      });
      await io.backend.joinRoom(hunter, { code: room.code, requestedRole: "hunter" });
      await io.backend.joinRoom(runner, { code: room.code, requestedRole: "runner" });
      await io.backend.joinRoom(other, { code: room.code, requestedRole: "runner" });
      await io.backend.startGame(hunter, { roomId: room.id });
      const at = now(io);
      await io.backend.publishLocation(hunter, {
        roomId: room.id,
        point: io.config.area.center,
        recordedAt: at,
        accuracyMeters: 5,
      });
      const runnerPoint = pointFromOffset(io.config.area.center, 8, 0);
      await io.backend.publishLocation(runner, {
        roomId: room.id,
        point: runnerPoint,
        recordedAt: at,
        accuracyMeters: 5,
      });
      await io.backend.publishLocation(other, {
        roomId: room.id,
        point: runnerPoint,
        recordedAt: at,
        accuracyMeters: 5,
      });
      const tag = await io.backend.requestTag(hunter, {
        roomId: room.id,
        targetUserId: runner.userId,
        idempotencyKey: "server-confirm",
      });
      const afterFirst = await io.backend.getSnapshot(hunter, room.id);
      io.assertions.check("server-confirms-tag", tag.status === "confirmed" && afterFirst.phase === "live", tag.status);
      await io.backend.requestTag(hunter, {
        roomId: room.id,
        targetUserId: other.userId,
        idempotencyKey: "server-confirm-2",
      });
      const tags = await io.backend.listTags(hunter, room.id);
      const snapshot = await io.backend.getSnapshot(hunter, room.id);
      io.assertions.check("two-confirmed-tags", tags.length === 2 && tags.every((item) => item.status === "confirmed"), `${tags.length}`);
      io.assertions.check(
        "jailing-every-runner-ends-the-game",
        snapshot.phase === "ended" && snapshot.victory?.winner === "hunters" && snapshot.victory.reason === "all_runners_jailed",
        snapshot.victory?.reason ?? snapshot.phase,
      );
      await expectError(io, "jailbreak-after-victory-is-closed", "invalid_state", () =>
        io.backend.jailbreak(runner, { roomId: room.id, runnerUserId: other.userId }, ["invalid_state"]),
      );
    },
    ["Authoritative mode jails the runner when the server accepts the tag. Runner confirmation is the other mode."],
  );
}
