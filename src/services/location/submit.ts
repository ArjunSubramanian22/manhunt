import { LocationError } from "./errors";
import { backoffDelayMs } from "./retry";
import { accessTokenUsable } from "./session";
import type {
  AuthSession,
  EndpointConfig,
  LocationSubmitBody,
  LocationSubmitRequest,
  LocationSubmitResult,
  LocationTransport,
  PlatformName,
  RetryPolicy,
  SubmitOutcome,
  TokenRefresher,
  TrackingLease,
  ValidatedSample,
} from "./types";

export interface SubmitDependencies {
  transport: LocationTransport;
  refresher?: TokenRefresher;
  policy: RetryPolicy;
  tokenRefreshSkewMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
}

export async function submitWithRetries(
  request: Omit<LocationSubmitRequest, "accessToken" | "tokenType" | "timeoutMs">,
  session: AuthSession,
  endpoint: EndpointConfig,
  deps: SubmitDependencies,
): Promise<SubmitOutcome> {
  let current = session;
  let refreshed = false;
  const started = deps.now();

  if (!accessTokenUsable(current, deps.now(), deps.tokenRefreshSkewMs)) {
    const refreshedSession = await refreshSession(current, endpoint, deps);
    if (!refreshedSession) {
      return { outcome: "unauthorized", session: current, result: null, attempts: 0 };
    }
    current = refreshedSession;
    refreshed = true;
  }

  let attempts = 0;
  let last: LocationSubmitResult | null = null;
  while (attempts < deps.policy.maxAttempts) {
    const elapsed = deps.now() - started;
    if (attempts > 0 && elapsed >= deps.policy.budgetMs) {
      return { outcome: "retry-exhausted", session: current, result: last, attempts };
    }
    attempts += 1;
    const budgetLeft = Math.max(1, deps.policy.budgetMs - (deps.now() - started));
    try {
      last = await deps.transport.submit({
        ...request,
        accessToken: current.accessToken,
        tokenType: current.tokenType && current.tokenType.length > 0 ? current.tokenType : "Bearer",
        extraHeaders: endpoint.extraHeaders,
        timeoutMs: Math.min(deps.policy.requestTimeoutMs, budgetLeft),
      });
    } catch {
      last = { ok: false, status: 0, retryable: true };
    }
    if (last.ok) {
      return { outcome: "submitted", session: current, result: last, attempts };
    }
    if (last.leaseExpired) {
      return { outcome: "lease-expired", session: current, result: last, attempts };
    }
    if (last.unauthorized) {
      if (!refreshed && deps.refresher) {
        const refreshedSession = await refreshSession(current, endpoint, deps);
        if (!refreshedSession) {
          return { outcome: "unauthorized", session: current, result: last, attempts };
        }
        current = refreshedSession;
        refreshed = true;
        continue;
      }
      return { outcome: "unauthorized", session: current, result: last, attempts };
    }
    if (!last.retryable) {
      return { outcome: "rejected", session: current, result: last, attempts };
    }
    if (attempts >= deps.policy.maxAttempts) {
      break;
    }
    const delay = backoffWithinBudget(attempts, deps, started);
    if (delay == null) {
      break;
    }
    await deps.sleep(delay);
  }
  return { outcome: "retry-exhausted", session: current, result: last, attempts };
}

async function refreshSession(
  session: AuthSession,
  endpoint: EndpointConfig,
  deps: SubmitDependencies,
): Promise<AuthSession | null> {
  if (!deps.refresher || !session.refreshToken) {
    return null;
  }
  try {
    const next = await deps.refresher.refresh(session, endpoint);
    if (!next.accessToken || !next.userId) {
      return null;
    }
    return next;
  } catch {
    return null;
  }
}

function backoffWithinBudget(
  attempts: number,
  deps: SubmitDependencies,
  started: number,
): number | null {
  const delay = backoffDelayMs(attempts, deps.policy, deps.random);
  if (deps.now() + delay - started >= deps.policy.budgetMs) {
    return null;
  }
  return delay;
}

export function buildSubmitBody(input: {
  submissionId: string;
  sample: ValidatedSample;
  heartbeat: boolean;
  lease: TrackingLease;
  session: AuthSession;
  platform: PlatformName;
  nowMs: number;
}): LocationSubmitBody {
  return {
    submissionId: input.submissionId,
    gameId: input.lease.gameId,
    playerId: input.lease.playerId,
    leaseId: input.lease.leaseId,
    leaseToken: input.lease.leaseToken,
    userId: input.session.userId,
    recordedAt: new Date(input.sample.recordedAtMs).toISOString(),
    submittedAt: new Date(input.nowMs).toISOString(),
    latitude: input.sample.latitude,
    longitude: input.sample.longitude,
    accuracyMeters: input.sample.accuracyMeters ?? 0,
    altitudeMeters: input.sample.altitudeMeters,
    speedMps: input.sample.speedMps,
    headingDegrees: input.sample.headingDegrees,
    ageMs: Math.max(0, input.nowMs - input.sample.recordedAtMs),
    mocked: input.sample.mocked,
    heartbeat: input.heartbeat,
    batteryOptimized: input.heartbeat,
    source: input.sample.source,
    platform: input.platform,
  };
}

export function assertSession(session: AuthSession): void {
  if (!session.userId || session.userId.trim().length === 0) {
    throw new LocationError("session-invalid", "A signed-in player is required before tracking can start.");
  }
  const hasAccess = session.accessToken.trim().length > 0;
  const hasRefresh = (session.refreshToken ?? "").trim().length > 0;
  if (!hasAccess && !hasRefresh) {
    throw new LocationError(
      "session-invalid",
      "The saved session has no access token or refresh token.",
    );
  }
}
