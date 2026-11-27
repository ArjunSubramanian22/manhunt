import { isManhuntError, type ErrorCode } from "./errors";

export interface AssertionRecord {
  name: string;
  status: "PASS" | "FAIL";
  detail: string;
}

export class AssertionRecorder {
  readonly records: AssertionRecord[] = [];

  check(name: string, ok: boolean, detail: string): void {
    this.records.push({ name, status: ok ? "PASS" : "FAIL", detail });
  }

  async rejects(name: string, code: ErrorCode, fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
      this.check(name, false, `expected ${code} but the call succeeded`);
    } catch (error) {
      if (isManhuntError(error) && error.code === code) {
        this.check(name, true, error.message);
        return;
      }
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      this.check(name, false, `expected ${code} but got ${detail}`);
    }
  }
}
