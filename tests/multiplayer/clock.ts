export interface Clock {
  now(): number;
  advance(ms: number): void;
}

/** Deterministic clock. Time moves only when the harness advances it. */
export class VirtualClock implements Clock {
  private current: number;

  constructor(current: number) {
    this.current = current;
  }

  now(): number {
    return this.current;
  }

  advance(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) {
      throw new Error(`Cannot advance the clock by ${ms}`);
    }
    this.current += ms;
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
