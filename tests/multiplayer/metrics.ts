import type { ErrorCode } from "./errors";

export interface OperationStats {
  operation: string;
  attempts: number;
  successes: number;
  expectedErrors: number;
  unexpectedErrors: number;
  unexpectedErrorRate: number;
  minMs: number;
  maxMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  byCode: Record<string, number>;
}

interface Bucket {
  samples: number[];
  successes: number;
  expectedErrors: number;
  unexpectedErrors: number;
  byCode: Map<string, number>;
}

export class Metrics {
  private readonly buckets = new Map<string, Bucket>();

  record(
    operation: string,
    durationMs: number,
    outcome: "ok" | "expected" | "unexpected",
    code?: ErrorCode | "unavailable",
  ): void {
    const bucket = this.bucket(operation);
    bucket.samples.push(durationMs);
    if (outcome === "ok") {
      bucket.successes += 1;
      return;
    }
    if (outcome === "expected") {
      bucket.expectedErrors += 1;
    } else {
      bucket.unexpectedErrors += 1;
    }
    if (code) {
      bucket.byCode.set(code, (bucket.byCode.get(code) ?? 0) + 1);
    }
  }

  snapshot(): OperationStats[] {
    return [...this.buckets.entries()]
      .map(([operation, bucket]) => toStats(operation, bucket))
      .sort((a, b) => a.operation.localeCompare(b.operation));
  }

  private bucket(operation: string): Bucket {
    const existing = this.buckets.get(operation);
    if (existing) return existing;
    const created: Bucket = {
      samples: [],
      successes: 0,
      expectedErrors: 0,
      unexpectedErrors: 0,
      byCode: new Map(),
    };
    this.buckets.set(operation, created);
    return created;
  }
}

function toStats(operation: string, bucket: Bucket): OperationStats {
  const attempts = bucket.samples.length;
  const sorted = [...bucket.samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const byCode: Record<string, number> = {};
  for (const [code, count] of bucket.byCode) {
    byCode[code] = count;
  }
  return {
    operation,
    attempts,
    successes: bucket.successes,
    expectedErrors: bucket.expectedErrors,
    unexpectedErrors: bucket.unexpectedErrors,
    unexpectedErrorRate: attempts === 0 ? 0 : bucket.unexpectedErrors / attempts,
    minMs: sorted[0] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
    meanMs: attempts === 0 ? 0 : total / attempts,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    byCode,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil(p * sorted.length) - 1;
  const index = Math.min(sorted.length - 1, Math.max(0, rank));
  return sorted[index] ?? 0;
}
