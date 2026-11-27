export type LocationErrorCode =
  | "not-configured"
  | "services-disabled"
  | "foreground-permission-denied"
  | "background-permission-denied"
  | "reduced-accuracy"
  | "lease-expired"
  | "lease-invalid"
  | "session-invalid"
  | "endpoint-invalid"
  | "web-geolocation-unavailable"
  | "tracking-start-failed"
  | "secure-store-not-configured"
  | "value-too-large"
  | "persistence-corrupt"
  | "notification-unavailable";

export type LocationRecovery = "settings" | "retry" | "none";

export class LocationError extends Error {
  readonly code: LocationErrorCode;
  readonly recovery: LocationRecovery;

  constructor(
    code: LocationErrorCode,
    message: string,
    recovery: LocationRecovery = "none",
  ) {
    super(message);
    this.name = "LocationError";
    this.code = code;
    this.recovery = recovery;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isLocationError(error: unknown): error is LocationError {
  return error instanceof LocationError;
}
