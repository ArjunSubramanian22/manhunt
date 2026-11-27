import type { GameplayAlert, GameplayAlertKind, GameplaySeverity } from "./types";

const SYSTEM_KINDS = new Set<GameplayAlertKind>([
  "tracking-interrupted",
  "location-stale",
  "lease-expired",
  "session-expired",
  "permission-revoked",
  "mocked-location-rejected",
  "battery-optimization-risk",
]);

const COPY: Record<
  Extract<
    GameplayAlertKind,
    | "tracking-interrupted"
    | "location-stale"
    | "lease-expired"
    | "session-expired"
    | "permission-revoked"
    | "mocked-location-rejected"
    | "battery-optimization-risk"
  >,
  { title: string; body: string; severity: GameplaySeverity }
> = {
  "tracking-interrupted": {
    title: "Location tracking hiccup",
    body: "HUNT is still trying to share your position. If this keeps happening, reopen the app.",
    severity: "warning",
  },
  "location-stale": {
    title: "GPS signal is stale",
    body: "HUNT has not received a fresh precise fix. Move into open sky or check that location is still allowed.",
    severity: "warning",
  },
  "lease-expired": {
    title: "Location sharing stopped",
    body: "Your game lease ended, so HUNT stopped sharing your position.",
    severity: "urgent",
  },
  "session-expired": {
    title: "Sign in again",
    body: "HUNT could not refresh your session, so location sharing stopped.",
    severity: "urgent",
  },
  "permission-revoked": {
    title: "Location permission is off",
    body: "HUNT stopped sharing your position because location permission changed.",
    severity: "urgent",
  },
  "mocked-location-rejected": {
    title: "Simulated location ignored",
    body: "A mock or simulated location was rejected and was not sent to the game.",
    severity: "warning",
  },
  "battery-optimization-risk": {
    title: "Battery settings may pause HUNT",
    body: "Allow unrestricted battery use for HUNT, or the phone may stop location updates while locked.",
    severity: "warning",
  },
};

export function systemAlert(kind: keyof typeof COPY, detail?: string): GameplayAlert {
  const copy = COPY[kind];
  return {
    kind,
    title: copy.title,
    body: detail ? `${copy.body} ${detail}` : copy.body,
    severity: copy.severity,
    data: { kind },
  };
}

export function createGameplayAlert(alert: GameplayAlert): GameplayAlert {
  const title = alert.title.trim();
  const body = alert.body.trim();
  if (title.length === 0 || body.length === 0) {
    throw new Error("Gameplay alerts need a title and a body.");
  }
  if (!isGameplayKind(alert.kind)) {
    throw new Error(`Unsupported gameplay alert kind: ${alert.kind}`);
  }
  return {
    kind: alert.kind,
    title,
    body,
    severity: alert.severity,
    data: { kind: alert.kind, ...alert.data },
  };
}

export function isSystemAlertKind(kind: GameplayAlertKind): boolean {
  return SYSTEM_KINDS.has(kind);
}

export function shouldSendAlert(log: Record<string, number>, kind: string, nowMs: number, cooldownMs: number): boolean {
  const previous = log[kind];
  if (previous == null) {
    return true;
  }
  return nowMs - previous >= cooldownMs;
}

function isGameplayKind(kind: string): kind is GameplayAlertKind {
  return (
    kind === "game-started" ||
    kind === "game-ended" ||
    kind === "game-paused" ||
    kind === "role-assigned" ||
    kind === "proximity-warning" ||
    kind === "player-eliminated" ||
    kind === "tracking-interrupted" ||
    kind === "location-stale" ||
    kind === "lease-expired" ||
    kind === "session-expired" ||
    kind === "permission-revoked" ||
    kind === "mocked-location-rejected" ||
    kind === "battery-optimization-risk"
  );
}
