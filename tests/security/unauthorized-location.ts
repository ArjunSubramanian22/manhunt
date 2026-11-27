import type { BackendFactory } from "../multiplayer/adapter";
import { expectError } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import type { GameEvent } from "../multiplayer/types";
import { openRoom, publish, runSecurityScenario } from "./fixture";

export function runUnauthorizedLocation(factory: BackendFactory): Promise<ScenarioResult> {
  return runSecurityScenario(
    "unauthorized-location",
    factory,
    async (io) => {
      const { room, host, hunters, runners, outsider } = await openRoom(io, 2, 2);
      const hunter = hunters[0] ?? host;
      const otherHunter = hunters[1] ?? host;
      const runner = runners[0];
      const otherRunner = runners[1];
      if (!runner || !otherRunner) return;

      await publish(io, hunter, room.id, 0, 0);
      await publish(io, otherHunter, room.id, 12, 0);
      await publish(io, runner, room.id, 30, 0);
      await publish(io, otherRunner, room.id, -30, 0);

      await expectError(io, "outsider-cannot-read-locations", "unauthorized", () =>
        io.backend.visibleLocations(outsider, room.id, ["unauthorized"]),
      );
      await expectError(io, "outsider-cannot-subscribe", "unauthorized", () =>
        io.backend.subscribe(outsider, room.id, () => {}, ["unauthorized"]),
      );

      const runnerEvents: GameEvent[] = [];
      const hunterEvents: GameEvent[] = [];
      await io.backend.subscribe(runner, room.id, (event) => runnerEvents.push(event));
      await io.backend.subscribe(hunter, room.id, (event) => hunterEvents.push(event));
      await publish(io, otherRunner, room.id, -28, 4);

      const runnerLeak = runnerEvents.some(
        (event) => event.type === "location" && event.sample.userId !== runner.userId,
      );
      const hunterLiveLeak = hunterEvents.some(
        (event) => event.type === "location" && event.sample.userId === otherRunner.userId,
      );
      io.assertions.check("runner-events-hide-other-live-fixes", !runnerLeak, "no foreign live fix");
      io.assertions.check("hunter-events-hide-live-runner-fixes", !hunterLiveLeak, "no live runner fix");

      const reveal = await io.backend.triggerReveal(hunter, { roomId: room.id });
      const runnerView = await io.backend.visibleLocations(runner, room.id);
      const hunterView = await io.backend.visibleLocations(otherHunter, room.id);
      io.assertions.check(
        "runner-sees-only-self",
        runnerView.every((sample) => sample.userId === runner.userId),
        runnerView.map((sample) => sample.userId).join(","),
      );
      io.assertions.check(
        "hunter-does-not-see-other-hunter",
        hunterView.every((sample) => sample.userId !== hunter.userId),
        hunterView.map((sample) => `${sample.userId}:${sample.visibility}`).join(","),
      );
      const revealed = hunterView.find((sample) => sample.userId === runner.userId);
      await publish(io, runner, room.id, 80, 10);
      const after = (await io.backend.visibleLocations(hunter, room.id)).find((sample) => sample.userId === runner.userId);
      io.assertions.check(
        "post-reveal-move-stays-hidden",
        Boolean(revealed) &&
          revealed?.visibility === "reveal" &&
          after?.point.lat === revealed?.point.lat &&
          after?.point.lng === revealed?.point.lng,
        revealed ? "held" : "missing",
      );
      const revealEvent = hunterEvents.find((event) => event.type === "reveal");
      const runnerReveal = runnerEvents.find((event) => event.type === "reveal");
      io.assertions.check(
        "reveal-event-for-a-runner-has-no-foreign-samples",
        runnerReveal?.type === "reveal" && runnerReveal.samples.every((sample) => sample.userId === runner.userId),
        runnerReveal?.type === "reveal" ? `${runnerReveal.samples.length} samples` : "no reveal event",
      );
      io.assertions.check(
        "reveal-event-for-a-hunter-includes-runners",
        revealEvent?.type === "reveal" && revealEvent.samples.some((sample) => sample.userId === runner.userId),
        reveal.id,
      );

      await publish(io, hunter, room.id, 80, 10);
      const pending = await io.backend.requestTag(hunter, {
        roomId: room.id,
        targetUserId: runner.userId,
        idempotencyKey: "jail-for-visibility",
      });
      await io.backend.confirmTag(runner, { roomId: room.id, tagId: pending.id });
      await publish(io, runner, room.id, 15, 15);
      const jailedView = await io.backend.visibleLocations(otherRunner, room.id);
      const hunterJailed = await io.backend.visibleLocations(hunter, room.id);
      io.assertions.check(
        "free-runner-can-see-a-jailed-runner",
        jailedView.some((sample) => sample.userId === runner.userId && sample.visibility === "jailed"),
        jailedView.map((sample) => sample.visibility).join(","),
      );
      io.assertions.check(
        "jailed-runner-is-live-for-hunters",
        hunterJailed.some(
          (sample) =>
            sample.userId === runner.userId && sample.visibility === "jailed" && sample.point.lat !== revealed?.point.lat,
        ),
        "live jail fix",
      );
    },
    [
      "Live runner positions stay off hunter maps until a reveal. Jailed runners are visible so a rescue can be attempted.",
      "Subscriptions are filtered the same way as reads. A non-member gets nothing.",
    ],
  );
}
