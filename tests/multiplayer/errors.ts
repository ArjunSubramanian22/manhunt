export const ErrorCodes = {
  unauthenticated: "unauthenticated",
  unauthorized: "unauthorized",
  forbidden: "forbidden",
  notFound: "not_found",
  conflict: "conflict",
  staleGps: "stale_gps",
  invalidState: "invalid_state",
  invalidArgument: "invalid_argument",
  outOfRange: "out_of_range",
  rateLimited: "rate_limited",
  unavailable: "unavailable",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export class ManhuntError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterMs?: number;

  constructor(code: ErrorCode, message: string, options?: { retryAfterMs?: number }) {
    super(message);
    this.name = "ManhuntError";
    this.code = code;
    if (options?.retryAfterMs !== undefined) {
      this.retryAfterMs = options.retryAfterMs;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isManhuntError(error: unknown): error is ManhuntError {
  return error instanceof ManhuntError;
}

export function fail(code: ErrorCode, message: string, retryAfterMs?: number): never {
  throw new ManhuntError(
    code,
    message,
    retryAfterMs === undefined ? undefined : { retryAfterMs },
  );
}
