import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ConfigOverrides } from "../../tests/multiplayer/config";
import { isProfileName, profileNames, runHarness } from "../../tests/multiplayer/harness";
import { loadAdapter } from "../../tests/multiplayer/load-adapter";
import { renderReport } from "../../tests/multiplayer/report";

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  const loaded = await loadAdapter(args.adapter);
  const report = await runHarness({
    profile: args.profile,
    factory: loaded.factory,
    adapterName: loaded.name,
    target: loaded.target,
    overrides: args.overrides,
  });
  const markdown = renderReport(report);
  const outDir = resolve(args.out);
  await mkdir(outDir, { recursive: true });
  await writeFile(resolve(outDir, "report.md"), markdown);
  await writeFile(resolve(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);

  console.log(`HARNESS ${report.status}`);
  console.log(`Target: ${report.target}`);
  console.log(`Profile: ${report.profile}`);
  for (const scenario of report.scenarios) {
    console.log(`${scenario.status}  ${scenario.name}  (${scenario.durationMs.toFixed(0)} ms)`);
    for (const assertion of scenario.assertions) {
      if (assertion.status === "FAIL") {
        console.log(`  FAIL ${assertion.name}: ${assertion.detail}`);
      }
    }
  }
  console.log(
    `${report.totals.passed}/${report.totals.scenarios} scenarios, ${report.totals.assertionsFailed} failed assertions, ${report.totals.unexpectedErrors} unexpected errors`,
  );
  console.log(`Report: ${resolve(outDir, "report.md")}`);
  if (loaded.name !== "memory") {
    console.log("Remote run creates users and rooms and does not delete them. Do not point this at production.");
  }
  if (report.status === "FAIL") {
    process.exitCode = 1;
  }
}

interface CliArgs {
  help: boolean;
  profile: "all" | "game-night" | "stress-50" | "races" | "auth" | "security";
  adapter: string;
  out: string;
  overrides: ConfigOverrides;
}

function parseArgs(argv: string[]): CliArgs {
  const overrides: ConfigOverrides = {};
  let help = false;
  let profile = "all";
  let adapter = "memory";
  let out = "scripts/load-test/out";
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];
    if (token === "--help" || token === "-h") {
      help = true;
      continue;
    }
    if (token === "--profile" && next) {
      profile = next;
      index += 1;
      continue;
    }
    if (token === "--adapter" && next) {
      adapter = next;
      index += 1;
      continue;
    }
    if (token === "--out" && next) {
      out = next;
      index += 1;
      continue;
    }
    if (token === "--seed" && next) {
      overrides.seed = numberArg(next, "--seed");
      index += 1;
      continue;
    }
    if (token === "--clients" && next) {
      overrides.clients = numberArg(next, "--clients");
      index += 1;
      continue;
    }
    if (token === "--hunters" && next) {
      overrides.hunters = numberArg(next, "--hunters");
      index += 1;
      continue;
    }
    if (token === "--runners" && next) {
      overrides.runners = numberArg(next, "--runners");
      index += 1;
      continue;
    }
    if (token === "--duration-ms" && next) {
      overrides.durationMs = numberArg(next, "--duration-ms");
      index += 1;
      continue;
    }
    if (token === "--max-p95-ms" && next) {
      overrides.thresholds = { ...overrides.thresholds, maxP95Ms: numberArg(next, token) };
      index += 1;
      continue;
    }
    if (token === "--location-ms" && next) {
      overrides.intervals = { ...overrides.intervals, locationPublishMs: numberArg(next, token) };
      index += 1;
      continue;
    }
    if (token === "--reveal-ms" && next) {
      overrides.intervals = { ...overrides.intervals, revealEveryMs: numberArg(next, token) };
      index += 1;
      continue;
    }
    if (token === "--tag-ms" && next) {
      overrides.intervals = { ...overrides.intervals, tagAttemptMs: numberArg(next, token) };
      index += 1;
      continue;
    }
    if (token === "--heartbeat-ms" && next) {
      overrides.intervals = { ...overrides.intervals, heartbeatMs: numberArg(next, token) };
      index += 1;
      continue;
    }
    if (token === "--auth-stagger-ms" && next) {
      overrides.intervals = { ...overrides.intervals, authStaggerMs: numberArg(next, token) };
      index += 1;
      continue;
    }
    if (token === "--join-stagger-ms" && next) {
      overrides.intervals = { ...overrides.intervals, joinStaggerMs: numberArg(next, token) };
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument ${token ?? ""}. Use --help.`);
  }
  if (!isProfileName(profile)) {
    throw new Error(`Unknown profile ${profile}. Expected one of: ${profileNames.join(", ")}`);
  }
  return { help, profile, adapter, out, overrides };
}

function numberArg(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${flag} expects a number`);
  return parsed;
}

function printHelp(): void {
  console.log(`Usage: node --import ./scripts/load-test/register.mjs scripts/load-test/run.ts [options]

Options:
  --profile <all|game-night|stress-50|races|auth|security>
  --adapter <memory|unimplemented|path-to-factory>
  --out <directory>
  --seed <number>
  --clients <number>      game-night and stress roster
  --hunters <number>
  --runners <number>
  --duration-ms <number>  game length for game-night and stress
  --max-p95-ms <number>   latency sanity budget for every scenario
  --location-ms <number>
  --reveal-ms <number>
  --tag-ms <number>
  --heartbeat-ms <number>
  --auth-stagger-ms <number>
  --join-stagger-ms <number>
`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});
