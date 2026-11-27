import type { NativeLocationClient, NativePermissionResponse, PermissionSnapshot, PlatformName } from "./types";

export function evaluatePermissions(input: {
  platform: "ios" | "android";
  servicesEnabled: boolean;
  foreground: NativePermissionResponse;
  background: NativePermissionResponse;
  requirePrecise: boolean;
  requireBackground: boolean;
}): PermissionSnapshot {
  const precise = preciseGranted(input.platform, input.foreground, input.background);
  const foregroundGranted = input.foreground.granted || input.foreground.status === "granted";
  const backgroundGranted = input.background.granted || input.background.status === "granted";
  let blockedReason: PermissionSnapshot["blockedReason"] = null;
  if (!input.servicesEnabled) {
    blockedReason = "services-disabled";
  } else if (!foregroundGranted) {
    blockedReason = "foreground-denied";
  } else if (input.requirePrecise && precise === false) {
    blockedReason = "reduced-accuracy";
  } else if (input.requireBackground && !backgroundGranted) {
    blockedReason = "background-denied";
  }
  const canTrackInBackground =
    input.servicesEnabled && foregroundGranted && backgroundGranted && precise !== false;
  const gameplayReady = input.requireBackground
    ? canTrackInBackground
    : input.servicesEnabled && foregroundGranted && precise !== false;
  return {
    servicesEnabled: input.servicesEnabled,
    foreground: foregroundGranted ? "granted" : input.foreground.status,
    background: backgroundGranted ? "granted" : input.background.status,
    canAskAgainForeground: input.foreground.canAskAgain,
    canAskAgainBackground: input.background.canAskAgain,
    precise,
    canTrackInBackground,
    gameplayReady,
    blockedReason,
  };
}

export async function readLocationPermissions(
  client: NativeLocationClient,
  platform: "ios" | "android",
  options: { requirePrecise: boolean; requireBackground: boolean },
): Promise<PermissionSnapshot> {
  const servicesEnabled = await client.hasServicesEnabled();
  const foreground = await client.getForegroundPermission();
  const background = await client.getBackgroundPermission();
  return evaluatePermissions({
    platform,
    servicesEnabled,
    foreground,
    background,
    requirePrecise: options.requirePrecise,
    requireBackground: options.requireBackground,
  });
}

/**
 * Foreground permission is requested first. iOS will not show the Always
 * prompt reliably until When In Use has been granted, and Android 11+ expects
 * the background prompt as a separate step.
 */
export async function acquireLocationPermissions(
  client: NativeLocationClient,
  platform: "ios" | "android",
  options: { requirePrecise: boolean; requireBackground: boolean },
): Promise<PermissionSnapshot> {
  const servicesEnabled = await client.hasServicesEnabled();
  if (!servicesEnabled) {
    const foreground = await client.getForegroundPermission();
    const background = await client.getBackgroundPermission();
    return evaluatePermissions({
      platform,
      servicesEnabled,
      foreground,
      background,
      requirePrecise: options.requirePrecise,
      requireBackground: options.requireBackground,
    });
  }

  let foreground = await client.getForegroundPermission();
  if (!isGranted(foreground) && foreground.canAskAgain) {
    foreground = await client.requestForegroundPermission();
  }
  if (!isGranted(foreground)) {
    const background = await client.getBackgroundPermission();
    return evaluatePermissions({
      platform,
      servicesEnabled,
      foreground,
      background,
      requirePrecise: options.requirePrecise,
      requireBackground: options.requireBackground,
    });
  }

  let background = await client.getBackgroundPermission();
  if (options.requireBackground && !isGranted(background) && background.canAskAgain) {
    background = await client.requestBackgroundPermission();
  }
  return evaluatePermissions({
    platform,
    servicesEnabled,
    foreground,
    background,
    requirePrecise: options.requirePrecise,
    requireBackground: options.requireBackground,
  });
}

export function permissionErrorMessage(snapshot: PermissionSnapshot, platform: PlatformName): string {
  switch (snapshot.blockedReason) {
    case "services-disabled":
      return "Location services are turned off. Turn location on to play.";
    case "foreground-denied":
      return "HUNT needs location access while you are in a game. Enable location for HUNT in system settings.";
    case "reduced-accuracy":
      return platform === "ios"
        ? "Precise Location is required. In iPhone Settings, open HUNT and turn Precise Location on."
        : "Precise location is required. Set HUNT's location permission to precise, not approximate.";
    case "background-denied":
      return platform === "ios"
        ? 'HUNT needs Always location access so tracking continues with the screen locked. Set Location to Always.'
        : "HUNT needs location access all the time so tracking continues with the screen locked. Choose Allow all the time.";
    default:
      return "Location permission is not available.";
  }
}

function isGranted(response: NativePermissionResponse): boolean {
  return response.granted || response.status === "granted";
}

function preciseGranted(
  platform: "ios" | "android",
  foreground: NativePermissionResponse,
  background: NativePermissionResponse,
): boolean | null {
  if (platform === "ios") {
    const accuracy = foreground.ios?.accuracy ?? background.ios?.accuracy;
    if (accuracy === "reduced") {
      return false;
    }
    if (accuracy === "full") {
      return true;
    }
    return null;
  }
  const accuracy = foreground.android?.accuracy ?? background.android?.accuracy;
  if (accuracy === "coarse" || accuracy === "none") {
    return false;
  }
  if (accuracy === "fine") {
    return true;
  }
  return null;
}
