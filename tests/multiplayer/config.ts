import type { PlayArea } from "./gps";
import type { AuthMode, GameRules } from "./types";

export interface Intervals {
  locationPublishMs: number;
  revealEveryMs: number;
  proximityCheckMs: number;
  tagAttemptMs: number;
  heartbeatMs: number;
  /** 0 starts every authentication before awaiting any of them. */
  authStaggerMs: number;
  /** 0 starts every join before awaiting any of them. */
  joinStaggerMs: number;
}

export interface Thresholds {
  maxUnexpectedErrors: number;
  maxAuthFailures: number;
  maxP95Ms: number;
}

export interface InjectedAuthFailure {
  clientId: string;
  code: "unauthenticated" | "rate_limited";
  message: string;
}

export interface AuthModel {
  mode: AuthMode;
  /** Null disables the simulated anonymous-signup bucket. */
  anonymousPerIpPerHour: number | null;
  /** Null disables the simulated token-endpoint burst. Burst capacity, not the sustained rate. */
  tokenBurst: number | null;
  /** Sustained token grants per 5 minutes. Used only to refill tokenBurst. */
  tokenSustainedPer5Min: number | null;
  injectedFailures: InjectedAuthFailure[];
}

export interface SimulationConfig {
  profile: string;
  seed: number;
  clients: number;
  hunters: number;
  runners: number;
  /** Virtual time is instantaneous. Wall time is for a remote adapter whose server clock is real. */
  time: "virtual" | "wall";
  ticks: number;
  tickMs: number;
  area: PlayArea;
  speeds: { hunterMps: number; runnerMps: number };
  intervals: Intervals;
  rules: GameRules;
  auth: AuthModel;
  /** Shared NAT address assigned to simulated phones unless a call overrides it. */
  sharedNetwork: string;
  thresholds: Thresholds;
}

export interface ConfigOverrides {
  seed?: number;
  clients?: number;
  hunters?: number;
  runners?: number;
  time?: "virtual" | "wall";
  intervals?: Partial<Intervals>;
  thresholds?: Partial<Thresholds>;
  durationMs?: number;
}

export const syntheticArea: PlayArea = {
  center: { lat: 30, lng: -97 },
  radiusMeters: 180,
};

export const defaultRules: GameRules = {
  durationMs: 30 * 60 * 1000,
  tagRadiusMeters: 15,
  jailbreakRadiusMeters: 15,
  staleAfterMs: 15_000,
  maxAccuracyMeters: 30,
  revealPeriodMs: 30_000,
  disputeWindowMs: 20_000,
  presenceTimeoutMs: 20_000,
  tagConfirmMode: "runner",
  maxMembers: 30,
  maxClockSkewMs: 2_000,
};

const defaultIntervals: Intervals = {
  locationPublishMs: 1_000,
  revealEveryMs: 5_000,
  proximityCheckMs: 1_000,
  tagAttemptMs: 1_000,
  heartbeatMs: 10_000,
  authStaggerMs: 0,
  joinStaggerMs: 0,
};

const defaultThresholds: Thresholds = {
  maxUnexpectedErrors: 0,
  maxAuthFailures: 0,
  maxP95Ms: 1_000,
};

const openAuth: AuthModel = {
  mode: "anonymous",
  anonymousPerIpPerHour: null,
  tokenBurst: null,
  tokenSustainedPer5Min: null,
  injectedFailures: [],
};

export function gameNightConfig(overrides: ConfigOverrides = {}): SimulationConfig {
  return applyOverrides(
    {
      profile: "game-night",
      seed: 20_261_128,
      clients: 30,
      hunters: 5,
      runners: 25,
      time: "virtual",
      ticks: 10,
      tickMs: 1_000,
      area: syntheticArea,
      speeds: { hunterMps: 4, runnerMps: 3 },
      intervals: { ...defaultIntervals },
      rules: { ...defaultRules, maxMembers: 30, tagConfirmMode: "runner" },
      auth: { ...openAuth, mode: "anonymous" },
      sharedNetwork: "203.0.113.10",
      thresholds: { ...defaultThresholds },
    },
    overrides,
  );
}

export function stressConfig(overrides: ConfigOverrides = {}): SimulationConfig {
  return applyOverrides(
    {
      profile: "stress-50",
      seed: 20_261_128,
      clients: 50,
      hunters: 5,
      runners: 45,
      time: "virtual",
      ticks: 20,
      tickMs: 1_000,
      area: syntheticArea,
      speeds: { hunterMps: 4, runnerMps: 3 },
      intervals: { ...defaultIntervals },
      rules: { ...defaultRules, maxMembers: 50, tagConfirmMode: "runner" },
      auth: { ...openAuth, mode: "preprovisioned" },
      sharedNetwork: "203.0.113.10",
      thresholds: { ...defaultThresholds },
    },
    overrides,
  );
}

export function applyOverrides(config: SimulationConfig, overrides: ConfigOverrides): SimulationConfig {
  const intervals = { ...config.intervals, ...defined(overrides.intervals) };
  const thresholds = { ...config.thresholds, ...defined(overrides.thresholds) };
  const rules = { ...config.rules };
  if (overrides.durationMs !== undefined) {
    rules.durationMs = overrides.durationMs;
  }

  let clients = config.clients;
  let hunters = config.hunters;
  let runners = config.runners;
  if (
    overrides.clients !== undefined ||
    overrides.hunters !== undefined ||
    overrides.runners !== undefined
  ) {
    hunters = overrides.hunters ?? hunters;
    if (overrides.clients !== undefined && overrides.runners === undefined) {
      clients = overrides.clients;
      runners = clients - hunters;
    } else if (overrides.runners !== undefined && overrides.clients === undefined) {
      runners = overrides.runners;
      clients = hunters + runners;
    } else {
      clients = overrides.clients ?? clients;
      runners = overrides.runners ?? runners;
    }
    if (hunters < 1 || runners < 1 || hunters + runners !== clients) {
      throw new Error(
        `Roster must be at least 1 hunter and 1 runner, and hunters + runners must equal clients. Got ${hunters} + ${runners} = ${hunters + runners}, clients ${clients}.`,
      );
    }
    rules.maxMembers = Math.max(rules.maxMembers, clients);
  }

  return {
    ...config,
    seed: overrides.seed ?? config.seed,
    time: overrides.time ?? config.time,
    clients,
    hunters,
    runners,
    intervals,
    thresholds,
    rules,
    auth: {
      ...config.auth,
      injectedFailures: [...config.auth.injectedFailures],
    },
    area: { ...config.area, center: { ...config.area.center } },
    speeds: { ...config.speeds },
  };
}

function defined<T extends object>(patch: Partial<T> | undefined): Partial<T> {
  if (!patch) return {};
  const next: Partial<T> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    if (patch[key] !== undefined) {
      next[key] = patch[key];
    }
  }
  return next;
}
