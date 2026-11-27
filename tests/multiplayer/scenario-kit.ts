import type { AdapterContext, BackendFactory } from "./adapter";
import { AssertionRecorder } from "./assertions";
import { VirtualClock, delay } from "./clock";
import type { ConfigOverrides, SimulationConfig } from "./config";
import { isManhuntError, type ErrorCode } from "./errors";
import { MeasuredBackend } from "./measured";
import { Metrics } from "./metrics";
import type { ScenarioResult } from "./report";
import type { AuthFailure, AuthSession, Role } from "./types";

export interface ClientSpec {
  clientId: string;
  displayName: string;
  role: Role;
}

export interface ScenarioIO {
  config: SimulationConfig;
  clock: VirtualClock;
  backend: MeasuredBackend;
  metrics: Metrics;
  assertions: AssertionRecorder;
  authFailures: AuthFailure[];
}

export function rosterFromConfig(config: SimulationConfig): ClientSpec[] {
  const specs: ClientSpec[] = [];
  for (let index = 1; index <= config.hunters; index += 1) {
    specs.push({ clientId: `hunter-${index}`, displayName: `Hunter ${index}`, role: "hunter" });
  }
  for (let index = 1; index <= config.runners; index += 1) {
    specs.push({ clientId: `runner-${index}`, displayName: `Runner ${index}`, role: "runner" });
  }
  if (specs.length !== config.clients) {
    throw new Error(`Roster ${specs.length} does not match client count ${config.clients}`);
  }
  return specs;
}

export async function createScenarioIO(
  config: SimulationConfig,
  factory: BackendFactory,
): Promise<ScenarioIO> {
  const clock = new VirtualClock(Date.UTC(2026, 10, 28, 18, 0, 0));
  const metrics = new Metrics();
  const context: AdapterContext = { clock, config, log: () => {} };
  const raw = await factory(context);
  return {
    config,
    clock,
    backend: new MeasuredBackend(raw, metrics),
    metrics,
    assertions: new AssertionRecorder(),
    authFailures: [],
  };
}

export function now(io: ScenarioIO): number {
  return io.backend.clockControl === "wall" ? Date.now() : io.clock.now();
}

export async function passTime(io: ScenarioIO, ms: number): Promise<void> {
  if (io.backend.clockControl === "wall") {
    await delay(ms);
    return;
  }
  io.clock.advance(ms);
}

export function recordAuthFailure(io: ScenarioIO, clientId: string, error: unknown): void {
  const failure: AuthFailure = {
    clientId,
    code: isManhuntError(error) ? error.code : "unavailable",
    message: error instanceof Error ? error.message : String(error),
    atMs: now(io),
  };
  if (isManhuntError(error) && error.retryAfterMs !== undefined) {
    failure.retryAfterMs = error.retryAfterMs;
  }
  io.authFailures.push(failure);
}

export async function expectError(
  io: ScenarioIO,
  name: string,
  code: ErrorCode,
  fn: () => Promise<unknown>,
): Promise<void> {
  await io.assertions.rejects(name, code, fn);
}

export function finalizeScenario(
  name: string,
  io: ScenarioIO,
  started: number,
  notes: string[] = [],
): ScenarioResult {
  const stats = io.metrics.snapshot();
  const unexpected = stats.reduce((sum, op) => sum + op.unexpectedErrors, 0);
  const worst = stats.reduce((max, op) => Math.max(max, op.p95Ms), 0);
  io.assertions.check(
    "unexpected-error-budget",
    unexpected <= io.config.thresholds.maxUnexpectedErrors,
    `${unexpected} unexpected errors (budget ${io.config.thresholds.maxUnexpectedErrors})`,
  );
  io.assertions.check(
    "latency-budget",
    worst <= io.config.thresholds.maxP95Ms,
    `worst p95 ${worst.toFixed(2)} ms (budget ${io.config.thresholds.maxP95Ms} ms)`,
  );
  io.assertions.check(
    "auth-failure-budget",
    io.authFailures.length <= io.config.thresholds.maxAuthFailures,
    `${io.authFailures.length} authentication failures (budget ${io.config.thresholds.maxAuthFailures})`,
  );
  const failed = io.assertions.records.some((record) => record.status === "FAIL");
  return {
    name,
    status: failed ? "FAIL" : "PASS",
    durationMs: performance.now() - started,
    assertions: io.assertions.records,
    metrics: stats,
    authFailures: [...io.authFailures],
    notes,
  };
}

export function crashedScenario(name: string, error: unknown, durationMs: number): ScenarioResult {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  return {
    name,
    status: "FAIL",
    durationMs,
    assertions: [{ name: "scenario-completed", status: "FAIL", detail: message.slice(0, 2_000) }],
    metrics: [],
    authFailures: [],
    notes: [],
  };
}

let harnessOverrides: ConfigOverrides = {};

/** The latency budget from the CLI applies to every scenario. Profiles keep their own rosters and durations. */
export function setHarnessOverrides(overrides: ConfigOverrides): void {
  harnessOverrides = overrides;
}

export async function withScenario(
  name: string,
  config: SimulationConfig,
  factory: BackendFactory,
  fn: (io: ScenarioIO) => Promise<void>,
  notes: string[] = [],
): Promise<ScenarioResult> {
  const started = performance.now();
  try {
    const io = await createScenarioIO(applyLatencyBudget(config), factory);
    await fn(io);
    return finalizeScenario(name, io, started, notes);
  } catch (error) {
    return crashedScenario(name, error, performance.now() - started);
  }
}

function applyLatencyBudget(config: SimulationConfig): SimulationConfig {
  if (!harnessOverrides.thresholds) return config;
  return {
    ...config,
    thresholds: { ...config.thresholds, ...harnessOverrides.thresholds },
  };
}

export async function signIn(
  io: ScenarioIO,
  spec: Pick<ClientSpec, "clientId" | "displayName">,
  options?: { refreshToken?: string; networkAddress?: string; expected?: ErrorCode[] },
): Promise<AuthSession | null> {
  try {
    return await io.backend.authenticate(
      {
        clientId: spec.clientId,
        displayName: spec.displayName,
        networkAddress: options?.networkAddress ?? io.config.sharedNetwork,
        mode: io.config.auth.mode,
        refreshToken: options?.refreshToken,
      },
      options?.expected ?? [],
    );
  } catch (error) {
    recordAuthFailure(io, spec.clientId, error);
    return null;
  }
}
