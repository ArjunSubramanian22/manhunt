import type { BackendFactory } from "./adapter";
import type { ConfigOverrides } from "./config";
import { gameNightConfig } from "./config";
import { buildReport, type HarnessReport, type ScenarioResult } from "./report";
import { runAuthoritativeTag } from "./scenarios/authoritative";
import { runAuthScenarios } from "./scenarios/auth";
import { runGameNight } from "./scenarios/game-night";
import { runGpsScenario } from "./scenarios/gps";
import { runRaceScenarios } from "./scenarios/races";
import { runStress } from "./scenarios/stress";
import { setHarnessOverrides } from "./scenario-kit";
import { runSecuritySuite } from "../security/run";

export const profileNames = ["all", "game-night", "stress-50", "races", "auth", "security"] as const;
export type ProfileName = (typeof profileNames)[number];

export function isProfileName(value: string): value is ProfileName {
  return (profileNames as readonly string[]).includes(value);
}

export interface HarnessOptions {
  profile: ProfileName;
  factory: BackendFactory;
  adapterName: string;
  target: string;
  overrides?: ConfigOverrides;
}

export async function runHarness(options: HarnessOptions): Promise<HarnessReport> {
  const overrides = options.overrides ?? {};
  setHarnessOverrides(overrides);
  const scenarios: ScenarioResult[] = [];
  const want = (name: ProfileName) => options.profile === "all" || options.profile === name;

  if (want("game-night")) {
    scenarios.push(await runGpsScenario(options.factory));
    scenarios.push(await runGameNight(options.factory, overrides));
    scenarios.push(await runAuthoritativeTag(options.factory));
  }
  if (want("stress-50")) {
    scenarios.push(await runStress(options.factory, overrides));
  }
  if (want("races")) {
    scenarios.push(...(await runRaceScenarios(options.factory, overrides)));
  }
  if (want("auth")) {
    scenarios.push(...(await runAuthScenarios(options.factory)));
  }
  if (want("security")) {
    scenarios.push(...(await runSecuritySuite(options.factory)));
  }

  return buildReport({
    profile: options.profile,
    adapter: options.adapterName,
    seed: overrides.seed ?? gameNightConfig().seed,
    target: options.target,
    scenarios,
  });
}
