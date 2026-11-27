import type { AssertionRecord } from "./assertions";
import { supabaseLimits, type SupabaseLimitBriefing } from "./limits";
import type { OperationStats } from "./metrics";
import type { AuthFailure } from "./types";

export interface ScenarioResult {
  name: string;
  status: "PASS" | "FAIL";
  durationMs: number;
  assertions: AssertionRecord[];
  metrics: OperationStats[];
  authFailures: AuthFailure[];
  notes: string[];
}

export interface HarnessReport {
  title: string;
  status: "PASS" | "FAIL";
  generatedAt: string;
  profile: string;
  adapter: string;
  seed: number;
  target: string;
  scenarios: ScenarioResult[];
  totals: {
    scenarios: number;
    passed: number;
    failed: number;
    assertions: number;
    assertionsFailed: number;
    authFailures: number;
    unexpectedErrors: number;
  };
  limits: SupabaseLimitBriefing;
}

export function buildReport(input: {
  profile: string;
  adapter: string;
  seed: number;
  target: string;
  scenarios: ScenarioResult[];
}): HarnessReport {
  const assertions = input.scenarios.reduce((sum, scenario) => sum + scenario.assertions.length, 0);
  const assertionsFailed = input.scenarios.reduce(
    (sum, scenario) => sum + scenario.assertions.filter((item) => item.status === "FAIL").length,
    0,
  );
  const authFailures = input.scenarios.reduce((sum, scenario) => sum + scenario.authFailures.length, 0);
  const unexpectedErrors = input.scenarios.reduce(
    (sum, scenario) => sum + scenario.metrics.reduce((inner, op) => inner + op.unexpectedErrors, 0),
    0,
  );
  const failed = input.scenarios.filter((scenario) => scenario.status === "FAIL").length;
  return {
    title: "HUNT multiplayer harness",
    status: failed === 0 ? "PASS" : "FAIL",
    generatedAt: new Date().toISOString(),
    profile: input.profile,
    adapter: input.adapter,
    seed: input.seed,
    target: input.target,
    scenarios: input.scenarios,
    totals: {
      scenarios: input.scenarios.length,
      passed: input.scenarios.length - failed,
      failed,
      assertions,
      assertionsFailed,
      authFailures,
      unexpectedErrors,
    },
    limits: supabaseLimits,
  };
}

export function renderReport(report: HarnessReport): string {
  const lines: string[] = [
    `# ${report.title}`,
    "",
    `Overall: ${report.status}`,
    "",
    `- Profile: ${report.profile}`,
    `- Adapter: ${report.adapter}`,
    `- Target: ${report.target}`,
    `- Seed: ${report.seed}`,
    `- Generated: ${report.generatedAt}`,
    `- Scenarios: ${report.totals.passed} passed, ${report.totals.failed} failed, ${report.totals.scenarios} total`,
    `- Assertions: ${report.totals.assertions - report.totals.assertionsFailed} passed, ${report.totals.assertionsFailed} failed`,
    `- Unexpected errors: ${report.totals.unexpectedErrors}`,
    `- Authentication failures recorded: ${report.totals.authFailures}`,
    "",
    "## Scenarios",
    "",
  ];

  for (const scenario of report.scenarios) {
    lines.push(`### ${scenario.name} — ${scenario.status}`);
    lines.push("");
    lines.push(`Duration ${scenario.durationMs.toFixed(0)} ms.`);
    if (scenario.notes.length > 0) {
      for (const note of scenario.notes) lines.push(`- ${note}`);
      lines.push("");
    }
    lines.push("| Assertion | Result | Detail |");
    lines.push("| --- | --- | --- |");
    for (const assertion of scenario.assertions) {
      lines.push(
        `| ${escapeCell(assertion.name)} | ${assertion.status} | ${escapeCell(assertion.detail)} |`,
      );
    }
    lines.push("");
    if (scenario.metrics.length > 0) {
      lines.push(
        "| Operation | Attempts | OK | Expected errors | Unexpected | Unexpected rate | Min ms | p50 | p95 | p99 | Max | Mean |",
      );
      lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
      for (const op of scenario.metrics) {
        lines.push(
          `| ${op.operation} | ${op.attempts} | ${op.successes} | ${op.expectedErrors} | ${op.unexpectedErrors} | ${pct(op.unexpectedErrorRate)} | ${ms(op.minMs)} | ${ms(op.p50Ms)} | ${ms(op.p95Ms)} | ${ms(op.p99Ms)} | ${ms(op.maxMs)} | ${ms(op.meanMs)} |`,
        );
      }
      lines.push("");
    }
    if (scenario.authFailures.length > 0) {
      lines.push("| Client | Code | Retry after ms | Message |");
      lines.push("| --- | --- | ---: | --- |");
      for (const failure of scenario.authFailures) {
        lines.push(
          `| ${escapeCell(failure.clientId)} | ${failure.code} | ${failure.retryAfterMs ?? ""} | ${escapeCell(failure.message)} |`,
        );
      }
      lines.push("");
    }
  }

  lines.push("## Supabase free-tier briefing");
  lines.push("");
  lines.push(`Checked ${report.limits.checkedOn}.`);
  lines.push("");
  lines.push(report.limits.summary);
  lines.push("");
  lines.push("| Limit | Value |");
  lines.push("| --- | ---: |");
  lines.push(`| Anonymous sign-ins per IP per hour | ${report.limits.anonymousSignInsPerIpPerHour} |`);
  lines.push(`| Token endpoint per 5 min per IP | ${report.limits.tokenEndpointPer5MinPerIp} |`);
  lines.push(`| Token endpoint burst | ${report.limits.tokenEndpointBurst} |`);
  lines.push(`| Built-in auth emails per hour | ${report.limits.builtInEmailsPerHour} |`);
  lines.push(`| Realtime connections | ${report.limits.realtimeConcurrentConnections} |`);
  lines.push(`| Realtime messages per second | ${report.limits.realtimeMessagesPerSecond} |`);
  lines.push(`| Realtime channel joins per second | ${report.limits.realtimeChannelJoinsPerSecond} |`);
  lines.push(`| Presence calls per client per 30s | ${report.limits.presenceCallsPerClientPer30Seconds} |`);
  lines.push(`| Nano direct DB connections | ${report.limits.databaseMaxConnectionsNano} |`);
  lines.push(`| Nano pooler clients | ${report.limits.poolerMaxClientsNano} |`);
  lines.push(`| Nano default pool size | ${report.limits.poolerDefaultPoolSizeNano} |`);
  lines.push("");
  return lines.join("\n");
}

function ms(value: number): string {
  return value.toFixed(2);
}

function pct(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}
