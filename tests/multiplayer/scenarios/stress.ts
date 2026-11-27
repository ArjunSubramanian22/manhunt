import type { BackendFactory } from "../adapter";
import { stressConfig, type ConfigOverrides } from "../config";
import type { ScenarioResult } from "../report";
import { withScenario } from "../scenario-kit";
import { ConcurrentSimulator } from "../simulator";

export function runStress(factory: BackendFactory, overrides: ConfigOverrides = {}): Promise<ScenarioResult> {
  const config = stressConfig(overrides);
  return withScenario(
    "stress-50",
    config,
    factory,
    async (io) => {
      const sim = new ConcurrentSimulator(io);
      await sim.authenticateAll();
      io.assertions.check("authenticated", sim.clients.every((client) => client.session), `${io.config.clients} sessions`);
      io.assertions.check("auth-failures-absent", io.authFailures.length === 0, `${io.authFailures.length}`);
      await sim.openRoom();
      const settled = await sim.joinAll();
      const rejected = settled.filter((result) => result.status === "rejected");
      io.assertions.check(
        "fifty-simultaneous-joins",
        rejected.length === 0 && settled.length === io.config.clients,
        `${settled.length - rejected.length}/${io.config.clients} joined`,
      );
      const host = sim.host();
      await io.backend.startGame(requiredSession(host.session), { roomId: requiredRoom(sim.room).id });
      await sim.runTicks("move-and-tag");
      const snapshot = await host.snapshot();
      const hunters = snapshot.members.filter((member) => member.role === "hunter").length;
      const runners = snapshot.members.filter((member) => member.role === "runner").length;
      const ids = new Set(snapshot.members.map((member) => member.membershipId));
      io.assertions.check("roster-held", hunters === io.config.hunters && runners === io.config.runners, `${hunters}/${runners}`);
      io.assertions.check("no-duplicate-memberships", ids.size === snapshot.members.length, `${ids.size}`);
      io.assertions.check("reveals-emitted", snapshot.revealCount >= 1, `${snapshot.revealCount}`);
      const publishes = io.metrics.snapshot().find((op) => op.operation === "publishLocation");
      io.assertions.check(
        "location-cadence",
        (publishes?.successes ?? 0) >= io.config.clients * io.config.ticks,
        `${publishes?.successes ?? 0} publishes`,
      );
    },
    [
      `${config.clients} clients, ${config.hunters} hunters and ${config.runners} runners.`,
      "Authentication is pre-provisioned so this profile does not spend the anonymous sign-in bucket.",
      "Tag attempts that miss, collide, or go stale are expected and do not fail the error budget.",
    ],
  );
}

function requiredSession<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing session");
  return value;
}

function requiredRoom<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing room");
  return value;
}
