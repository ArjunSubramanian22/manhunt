import type { BackendFactory } from "../adapter";
import { gameNightConfig } from "../config";
import type { ScenarioResult } from "../report";
import { expectError, passTime, signIn, withScenario } from "../scenario-kit";
import { ConcurrentSimulator } from "../simulator";
import type { AuthSession } from "../types";

export async function runAuthScenarios(factory: BackendFactory): Promise<ScenarioResult[]> {
  return [await runAnonymousLimit(factory), await runTokenBurst(factory), await runAuthFailureReport(factory)];
}

function runAnonymousLimit(factory: BackendFactory): Promise<ScenarioResult> {
  const config = gameNightConfig({ clients: 31, hunters: 1, runners: 30 });
  config.profile = "anonymous-same-network";
  config.auth = {
    mode: "anonymous",
    anonymousPerIpPerHour: 30,
    tokenBurst: null,
    tokenSustainedPer5Min: null,
    injectedFailures: [],
  };
  config.thresholds = { maxUnexpectedErrors: 0, maxAuthFailures: 3, maxP95Ms: 1_000 };
  return withScenario(
    "anonymous-same-network",
    config,
    factory,
    async (io) => {
      const specs = Array.from({ length: 31 }, (_, index) => ({
        clientId: `player-${index + 1}`,
        displayName: `Player ${index + 1}`,
      }));
      const sessions = await Promise.all(specs.map((spec) => signIn(io, spec, { expected: ["rate_limited"] })));
      const created = sessions.filter((session): session is AuthSession => session !== null);
      io.assertions.check("thirty-anonymous-signups", created.length === 30, `${created.length}`);
      io.assertions.check("thirty-first-is-rate-limited", io.authFailures.length === 1, `${io.authFailures.length}`);
      io.assertions.check("reported-as-rate-limited", io.authFailures[0]?.code === "rate_limited", io.authFailures[0]?.code ?? "missing");
      io.assertions.check(
        "retry-after-is-reported",
        (io.authFailures[0]?.retryAfterMs ?? 0) > 0,
        `${io.authFailures[0]?.retryAfterMs ?? 0} ms`,
      );

      const first = created[0];
      if (!first) return;
      const refreshed = await signIn(
        io,
        { clientId: first.clientId, displayName: first.displayName },
        { refreshToken: first.refreshToken, expected: ["rate_limited", "unauthenticated"] },
      );
      io.assertions.check("refresh-keeps-the-user", refreshed?.userId === first.userId, refreshed?.userId ?? "missing");
      io.assertions.check(
        "refresh-rotates-the-access-token",
        Boolean(refreshed) && refreshed?.accessToken !== first.accessToken,
        "rotated",
      );
      io.assertions.check("refresh-does-not-spend-an-anonymous-signup", io.authFailures.length === 1, `${io.authFailures.length}`);
      await expectError(io, "rotated-token-rejects-the-old-access-token", "unauthenticated", () =>
        io.backend.createRoom(first, { caps: { hunters: 1, runners: 1 } }, ["unauthenticated"]),
      );
      if (refreshed) {
        await io.backend.createRoom(refreshed, { caps: { hunters: 1, runners: 1 } });
      }

      const extra = await signIn(io, { clientId: "player-32", displayName: "Player 32" }, { expected: ["rate_limited"] });
      io.assertions.check("bucket-stays-empty", extra === null && io.authFailures.length === 2, `${io.authFailures.length}`);
      const cellular = await signIn(
        io,
        { clientId: "player-cellular", displayName: "Cellular" },
        { networkAddress: "198.51.100.8", expected: ["rate_limited"] },
      );
      io.assertions.check("other-networks-have-their-own-bucket", cellular !== null, cellular ? "signed in" : "blocked");

      await passTime(io, 120_000);
      const restored = await signIn(io, { clientId: "player-33", displayName: "Player 33" }, { expected: ["rate_limited"] });
      const blockedAgain = await signIn(io, { clientId: "player-34", displayName: "Player 34" }, { expected: ["rate_limited"] });
      io.assertions.check("hourly-bucket-refills-one-token", restored !== null && blockedAgain === null, `${io.authFailures.length} failures`);
      io.assertions.check("three-failures-are-all-reported", io.authFailures.length === 3, `${io.authFailures.length}`);
    },
    [
      "Models the Supabase anonymous signup bucket: 30 per hour per IP, burst equal to the limit.",
      "A refresh resumes the same user and does not create another anonymous user.",
      "A second public IP has a separate bucket. TEST-NET addresses are used, not live traffic.",
    ],
  );
}

function runTokenBurst(factory: BackendFactory): Promise<ScenarioResult> {
  const config = gameNightConfig({ clients: 31, hunters: 1, runners: 30 });
  config.profile = "token-burst";
  config.auth = {
    mode: "preprovisioned",
    anonymousPerIpPerHour: null,
    tokenBurst: 30,
    tokenSustainedPer5Min: 150,
    injectedFailures: [],
  };
  config.thresholds = { maxUnexpectedErrors: 0, maxAuthFailures: 2, maxP95Ms: 1_000 };
  return withScenario(
    "token-burst",
    config,
    factory,
    async (io) => {
      const specs = Array.from({ length: 31 }, (_, index) => ({
        clientId: `token-${index + 1}`,
        displayName: `Token ${index + 1}`,
      }));
      const sessions = await Promise.all(specs.map((spec) => signIn(io, spec, { expected: ["rate_limited"] })));
      const created = sessions.filter((session) => session !== null);
      io.assertions.check("token-burst-allows-thirty", created.length === 30, `${created.length}`);
      io.assertions.check("thirty-first-token-is-limited", io.authFailures.length === 1, `${io.authFailures.length}`);
      await passTime(io, 2_000);
      const restored = await signIn(io, { clientId: "token-32", displayName: "Token 32" }, { expected: ["rate_limited"] });
      const blocked = await signIn(io, { clientId: "token-33", displayName: "Token 33" }, { expected: ["rate_limited"] });
      io.assertions.check(
        "token-bucket-refills-within-two-seconds",
        restored !== null && blocked === null && io.authFailures.length === 2,
        `${io.authFailures.length} failures`,
      );
    },
    ["Models the token endpoint used by password sign-in and session refresh: burst 30, sustained 150 per 5 minutes."],
  );
}

function runAuthFailureReport(factory: BackendFactory): Promise<ScenarioResult> {
  const config = gameNightConfig({ clients: 4, hunters: 2, runners: 2 });
  config.profile = "auth-failure-report";
  config.auth = {
    ...config.auth,
    injectedFailures: [
      { clientId: "hunter-2", code: "unauthenticated", message: "injected authentication failure" },
      { clientId: "runner-2", code: "unauthenticated", message: "injected authentication failure" },
    ],
  };
  config.thresholds = { ...config.thresholds, maxAuthFailures: 2 };
  return withScenario("auth-failure-report", config, factory, async (io) => {
    const sim = new ConcurrentSimulator(io);
    await sim.authenticateAll();
    const reported = [...io.authFailures.map((failure) => failure.clientId)].sort();
    io.assertions.check(
      "failures-are-attributed-to-clients",
      reported.join(",") === "hunter-2,runner-2",
      reported.join(",") || "none",
    );
    io.assertions.check(
      "failure-codes-and-messages-are-kept",
      io.authFailures.every((failure) => failure.code === "unauthenticated" && failure.message === "injected authentication failure"),
      io.authFailures.map((failure) => failure.code).join(","),
    );
    const signedIn = sim.clients.filter((client) => client.session).map((client) => client.spec.clientId);
    io.assertions.check("successful-clients-are-omitted", signedIn.length === 2 && !signedIn.includes("hunter-2"), signedIn.join(","));
  });
}
