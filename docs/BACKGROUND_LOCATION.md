# Background location

This module is the live-location subsystem for HUNT. It tracks a player on iOS, Android, and the web, validates each GPS fix, and submits it through a backend the game team supplies. It does not create tables, change auth, or decide game rules.

**Unit tests cover the decision logic. They do not prove that locked-screen GPS works.** Background location has to be confirmed on a physical iPhone and a physical Android phone using a development build. Expo Go cannot do it. The iOS Simulator and the Android Emulator cannot stand in for that test. Do not tell players that locked-screen tracking works until the checklist at the bottom has passed on real hardware.

## What the game team integrates

Own the call sites. This module owns the tracking loop.

```ts
import { createHuntLocation } from "./src/services/location";
import type { LocationTransport } from "./src/services/location";

const transport: LocationTransport = {
  async submit(request) {
    // Map request.body onto whatever table or edge function you already have.
    // Return a result. Do not throw for an HTTP error you can classify.
    return { ok: true, status: 201, retryable: false };
  },
};

export const huntLocation = createHuntLocation({
  platform, // "ios" | "android" | "web"
  location, // expo-location module
  taskManager, // expo-task-manager module
  secureStore, // expo-secure-store module
  notifications, // expo-notifications module
  stateStore, // persistent key-value store, see below
  transport,
});

huntLocation.installBackgroundTask();
```

`LocationTransport.submit` is the only backend seam. The database schema stays yours. A non-2xx result should set:

| Situation | `ok` | `status` | `retryable` | extra |
| --- | --- | --- | --- | --- |
| Stored | `true` | 200 or 201 | `false` | |
| Timeout, 408, 429, 5xx, offline | `false` | that status, or `0` for a network failure | `true` | |
| Bad payload | `false` | 400 or 422 | `false` | |
| Access token rejected | `false` | 401 | `false` | `unauthorized: true` |
| Game or lease is over | `false` | 410, or any status whose body contains `lease_expired` | `false` | `leaseExpired: true` |

Retries: 3 attempts, about 400ms then 800ms, 20% jitter, 10 second budget, 4 second request timeout. The same `submissionId` is reused for every attempt. Dedupe on it. There is also an `Idempotency-Key` header when the built-in fetch transport is used.

401 refreshes the session once, if a refresh token and a refresher exist, then retries. A second 401 stops tracking and clears the saved session. 410, or a body that says the lease expired, stops GPS and clears the lease so a late fix cannot keep uploading.

## Dependencies

Install the copies that belong to the Expo SDK the app already uses. Do not mix an `expo-location` from a different SDK.

- `expo-location`
- `expo-task-manager`
- `expo-secure-store`
- `expo-notifications`
- `expo-file-system` is the recommended persistent queue. Skip it only if you pass another `stateStore`.

No Supabase package is required inside this module. Pass a transport that calls your client.

## Native configuration

These changes belong in `app.config.ts` (or `app.json`). They are not applied in this branch. A new native binary is required after you add them. OTA updates cannot turn on background location.

```ts
plugins: [
  [
    "expo-location",
    {
      locationWhenInUsePermission:
        "HUNT uses your location while you are in a game so other players can see where you are.",
      locationAlwaysAndWhenInUsePermission:
        "HUNT needs Always location so the game can keep sharing your position while your phone is locked.",
      isIosBackgroundLocationEnabled: true,
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    },
  ],
  [
    "expo-notifications",
    {
      // Optional. Android notification icons must be white on transparent, about 96x96.
      // color: "#1B1B1B",
    },
  ],
],
ios: {
  infoPlist: {
    UIBackgroundModes: ["location"],
  },
},
```

`isAndroidForegroundServiceEnabled` defaults to true when background location is enabled. It adds `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_LOCATION`. Android 14 will crash a location foreground service without that permission. Set it explicitly so a later SDK default change cannot drop it.

If you are not using prebuild, add the same keys by hand:

- iOS `Info.plist`: `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, and `UIBackgroundModes` = `location`.
- Android manifest: `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`.

Suggested permission copy, so the system prompt matches what the game is doing:

- When in use: "HUNT uses your location while you are in a game so other players can see where you are."
- Always: "HUNT needs Always location so the game can keep sharing your position while your phone is locked."

## Wire the task at module scope

The background task has to be defined while the JS bundle evaluates. A locked phone can relaunch the bundle without mounting React. A `useEffect` is too late, and it does not run at all in a headless launch.

```tsx
import { Platform } from "react-native";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import { createHuntLocation } from "../src/services/location";
import { transport } from "../src/locationTransport";
import { locationStateStore } from "../src/locationStateStore";

const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web";

export const huntLocation = createHuntLocation({
  platform,
  location: Location,
  taskManager: TaskManager,
  secureStore: SecureStore,
  notifications: Notifications,
  stateStore: locationStateStore,
  transport,
});

huntLocation.installBackgroundTask();
```

The task name is `HUNT_BACKGROUND_LOCATION_V1`. Do not rename it after a build has shipped, or the OS will keep a registration the new bundle does not handle.

Import that module from the first line of the root layout, before navigation. Call `huntLocation.service.reconcileOnLaunch()` once the app is in the foreground again. That restarts updates if Android killed the process and the lease is still valid. It does not show a permission prompt.

Hooks, if you want them:

```tsx
import { useLocationPermissions, useLocationTracking } from "../src/hooks/location";

const tracking = useLocationTracking(huntLocation.service);
const permissions = useLocationPermissions(huntLocation.service);
```

Stop tracking from the game lifecycle:

```ts
await huntLocation.service.stop("left-game");
await huntLocation.service.stop("game-ended");
await huntLocation.service.stop("sign-out"); // also deletes the saved session
```

`left-game` and `game-ended` delete the lease, the endpoint, and any queued fixes. They keep the session so the next match can start quickly. Call one of them as soon as the player is out of the match. Do not wait for the next GPS fix.

## Session storage and the lock screen

iOS Keychain items default to "when unlocked". A background upload then fails with "User interaction is not allowed" while the screen is locked. This module writes secrets with `SecureStore.AFTER_FIRST_UNLOCK`, which is readable after the first unlock since boot, including while locked.

Do not also write the same token with the default accessibility. The stricter item wins until it is overwritten.

The historical iOS secure-store budget is about 2048 bytes per value. If the access token does not fit, the module stores only the refresh token and refreshes before the next upload. For a long match, pass a refresh URL:

```ts
endpoint: {
  submitUrl: "https://<project>.supabase.co/functions/v1/location",
  extraHeaders: { apikey: "<anon key, never the service role>" },
  refreshUrl: "https://<project>.supabase.co/auth/v1/token?grant_type=refresh_token",
  refreshHeaders: { apikey: "<anon key>" },
}
```

The default refresher POSTs JSON `{ "refresh_token": "..." }` and accepts a Supabase-style `{ access_token, refresh_token, expires_in, user: { id } }` body. Pass your own `tokenRefresher` if the auth server differs.

Never put a service-role key, access token, or refresh token in a URL or in `extraHeaders`. The module rejects `service_role` and `sb_secret_` header values, and it rejects tokens in the query string. Player auth goes in `Authorization`.

## Lease

Every upload is authorized by a lease:

```ts
{
  leaseId: string;
  gameId: string;
  playerId: string;
  issuedAtMs: number;
  expiresAtMs: number;
  leaseToken?: string;
}
```

Tracking stops itself when `Date.now()` reaches `expiresAtMs`. That is the backstop if the phone is locked and the player cannot press "leave".

For a locked-screen match, either:

- set `expiresAtMs` to the scheduled end of the match, and reject uploads server-side when the match ends (`leaseExpired: true`), or
- set `endpoint.renewUrl` (or pass `leaseRenewer`) so the background task can extend the lease.

The task renews when the lease has 60 seconds or less left. The renewed lease must be the same `gameId` and `playerId`. If you only renew from a foreground screen, a five-minute lock will end tracking as soon as the short lease runs out.

```ts
// POST renewUrl with Authorization and { leaseId, gameId, playerId, leaseToken }
// Respond with the same lease shape, or with issuedAt / expiresAt ISO strings.
```

## What gets uploaded

```ts
{
  submissionId: string;
  gameId: string;
  playerId: string;
  leaseId: string;
  leaseToken?: string;
  userId: string;
  recordedAt: string; // ISO time of the GPS fix
  submittedAt: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  altitudeMeters: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  ageMs: number;
  mocked: boolean;
  heartbeat: boolean;
  batteryOptimized: boolean;
  source: "gps" | "network" | "browser" | "unknown";
  platform: "ios" | "android" | "web";
}
```

The client drops a fix before upload when:

- latitude or longitude is out of range, or both are exactly 0
- accuracy is missing, 0, or worse than 75 meters
- the fix is older than 45 seconds, or more than 5 seconds in the future
- the platform marks it mocked (Android mock provider, or a simulated iOS location)

`heartbeat: true` means the player has not moved enough to justify a new point, but the match still needs a fresh timestamp. Treat the coordinates as current. `batteryOptimized` is true on those heartbeats.

Movement uploads when the player has moved at least 10 meters, or is moving at least 0.8 m/s and 8 seconds have passed. Otherwise the next upload is the 25 second heartbeat.

Queued fixes that are still fresh are retried. Fixes older than 45 seconds are discarded rather than backfilled. A live hunt is better with a gap than with a position from a minute ago presented as now. The server should apply the same age check.

## Battery and the native task

The OS is asked for high accuracy, not navigation-grade accuracy. `distanceInterval` is 0 so a player who is standing still still produces fixes while the screen is locked. iOS automatic pauses are off. The blue background-location indicator is on. Android uses a foreground service that is not killed just because the activity is destroyed (`killServiceOnDestroy: false`), with a persistent notification:

- Title: "HUNT location is on"
- Body: "Sharing your position with the game until you leave or the match ends."

Uploads are filtered in JS, which saves radio use. The GPS chip still runs during a match. That is the cost of locked-screen play. Expect a warm phone over a long game. Do not switch this to balanced accuracy or a large distance filter for the first event; hiding players will disappear.

Android can still defer or kill the process. Pass a `batteryOptimization` helper that reports `"ignored"` or `"restricted"`. When it is restricted, the player gets one warning notification asking them to allow unrestricted battery use. The module does not ship an intent launcher. One way to open the system dialog:

```ts
import * as IntentLauncher from "expo-intent-launcher";

await IntentLauncher.startActivityAsync(
  IntentLauncher.ActivityAction.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
  { data: "package:<your.package.name>" },
);
```

That needs `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` in the manifest if you use it. Stock Android is the easy case. Samsung, Xiaomi, Oppo, Vivo, and Huawei can still kill a foreground service. [dontkillmyapp.com](https://dontkillmyapp.com) is the vendor-specific checklist. Ask those players to exempt HUNT before the match.

The retry queue must survive process death. Memory is the default on native and it will lose failed uploads if the process is killed. Use app-private storage:

```ts
import { createJsonFileKeyValueStore } from "./src/services/location";

// Use the expo-file-system import your SDK documents. Keep the file in the
// app sandbox (documentDirectory), not a shared downloads folder.
const path = documentDirectory + "hunt-location-state.json";

export const locationStateStore = createJsonFileKeyValueStore({
  async read() {
    if (!(await fileExists(path))) return null;
    return readText(path);
  },
  write(contents) {
    return writeText(path, contents);
  },
});
```

Do not put the access token in this file. Tokens stay in SecureStore. The queue can contain coordinates and a lease token, so keep it in the app sandbox. The store only needs `read()` and `write(string)`.

## Web

There is no background geolocation on the web. Closing or hiding the tab stops the watch. `createHuntLocation({ platform: "web" })` uses `navigator.geolocation.watchPosition` with `enableHighAccuracy: true` and `maximumAge: 0` (so a cached fix is not treated as live) and requests a Screen Wake Lock so a visible tab does not sleep.

Wake Lock is released when the tab is hidden and requested again when it becomes visible, but only after `start()` has been called. Browsers will not grant it without a user gesture, and they will not track a locked phone. Web play is "this tab stays open". `reconcileOnLaunch()` will not silently restart a browser watch.

Session storage for web is `sessionStorage` unless you pass `secretStore` / `webStorage`. It ends when the tab does.

## Gameplay notifications

`presentGameplayAlert` is the supported way to raise a local notification while the phone is locked. Kinds:

`game-started`, `game-ended`, `game-paused`, `role-assigned`, `proximity-warning`, `player-eliminated`, `tracking-interrupted`, `location-stale`, `lease-expired`, `session-expired`, `permission-revoked`, `mocked-location-rejected`, `battery-optimization-risk`

The location loop emits the tracking ones itself, at most once every two minutes per kind. Game copy for the others comes from you:

```ts
await huntLocation.service.presentGameplayAlert({
  kind: "proximity-warning",
  title: "Someone is close",
  body: "A player is near your last position.",
  severity: "urgent",
});
```

Android uses channel `hunt-gameplay` with high importance, the default sound, vibration, and public lock-screen visibility. Channel importance is fixed the first time the channel is created; reinstall the app if you need to change it during testing.

iOS shows these as local notifications. If you also need them while the app is in the foreground, set `Notifications.setNotificationHandler` in your app shell. This module does not replace your handler. Remote push is not part of this module.

Permission for notifications is requested when native tracking starts. If the player denies it, tracking still runs. The foreground-service notification on Android is separate and does not depend on that permission.

## Permissions at runtime

Order is fixed: location services on, then foreground ("while using"), then background ("Always" / "Allow all the time"). Approximate location is rejected. iOS Precise Location must be on. Android must be fine, not coarse.

Default `start()` on iOS and Android requires the background grant. If the player only allows "while using", start fails with `LocationError` code `background-permission-denied` and `recovery: "settings"`. Show `error.message` and send them to system settings. "Allow Once" on iOS cannot be upgraded to Always in the same session; they have to change it in Settings.

Foreground-only mode is available with `start({ mode: "foreground", ... })` for a screen that is staying open. It is not enough for a locked phone.

## Thirty players tomorrow

Per device, this client aims for a point about every 8–25 seconds, plus a heartbeat at 25 seconds when the player is still. Thirty phones is on the order of a few requests per second, with bursts if heartbeats line up. The endpoint should answer in well under a second and upsert on `submissionId`.

Each phone is independent. One OEM killing a process does not affect the other 29. The failure mode that takes a player off the map is local: permission, battery kill, force quit, expired lease, or expired session.

Platform facts that code cannot override:

- Force-quitting on iOS stops location until the player opens the app again.
- Android does not reliably relaunch a killed app for a location event. `killServiceOnDestroy: false` survives some swipe-aways and not others. `reconcileOnLaunch()` repairs it the next time the app is open, if the lease is still valid.
- A development build is required. Expo Go does not support this background mode.

## Run the unit tests

From the repo root, after this branch is checked out:

```bash
node --experimental-strip-types --import ./tests/location/register.mjs --test tests/location/*.test.ts
```

The register hook only adds `.ts` so Node can load the extensionless imports. It is not used by the app. No extra test dependency is required. These tests stub Expo. A green run means the filter, lease, retry, and stop rules behaved as written. It does not mean a locked phone reported GPS.

## Physical device checklist

Run this on a development build installed on hardware. One iPhone and one Android phone is the minimum before 30 people depend on it. Walk at least 50 meters during the five locked minutes. Record the server timestamps. Pass only if a fresh point (age under 45 seconds, accuracy at or under 75 meters) arrives at least every 30 seconds for the whole five minutes, including while the screen is locked, and if uploads stop after the player leaves.

### iPhone

- [ ] Development build, not Expo Go, not the Simulator.
- [ ] Settings → HUNT → Location is Always, Precise Location is on.
- [ ] Low Power Mode noted. If it is on and points stall, repeat with it off and record which one failed.
- [ ] Join a test match. The status bar location indicator is visible before you lock.
- [ ] Lock the screen. Walk for five minutes. Do not force-quit.
- [ ] Server shows points at least every 30 seconds, accuracy ≤ 75 m, `mocked` false.
- [ ] Unlock, leave the match. The indicator clears and the next interval produces no new point for that player.
- [ ] Force-quit. Confirm points stop. Confirm they do not resume until the app is opened and the player rejoins. That stop is expected.
- [ ] Airplane mode for 30 seconds, then radios back on. Either a queued fresh point arrives once, or the gap is simply missing. The same `submissionId` must not create two rows.

### Android

- [ ] Physical phone, not an emulator. Record the manufacturer.
- [ ] Location permission is Precise and Allow all the time.
- [ ] The "HUNT location is on" foreground-service notification is visible and stays visible with the screen locked.
- [ ] Battery optimization for HUNT is unrestricted. On Samsung, Xiaomi, Oppo, Vivo, or Huawei, also disable that vendor's extra app-sleep or autostart block.
- [ ] Lock the screen. Walk for five minutes. Do not swipe the app away.
- [ ] Server shows points at least every 30 seconds, accuracy ≤ 75 m.
- [ ] Leave the match. The foreground notification goes away and points stop.
- [ ] Start again, then swipe the app out of Recents. Record whether points continue. `killServiceOnDestroy: false` is necessary and not sufficient. A kill here is a device failure, not a passing test.
- [ ] Leave the phone still, screen off, for five minutes. Heartbeats should still arrive about every 25–30 seconds. If they stop, the vendor is freezing the process.

If either phone misses the five-minute lock test, do not ship that build to the 30 players. Fix the permission, the lease length, or the vendor battery setting, then run the checklist again.
