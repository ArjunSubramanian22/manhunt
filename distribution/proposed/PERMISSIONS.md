# Native permission recommendations

`app.config.ts` already includes the `expo-location` plugin with background location enabled, the iOS purpose strings, `UIBackgroundModes: ["location"]`, and an explicit Android `permissions` list. Keep those purpose strings. They tell the player that location is used for the boundary, hunter warnings, and approximate pings.

An explicit `android.permissions` array replaces Expo's generated list. After prebuild, confirm the manifest still contains `INTERNET` in addition to the location and foreground-service entries already named in `app.config.ts`. The plugin in `app.config.distribution.js` is the same recommendation for an app config that does not have this block yet.

These prompts are required for a GPS match that continues with the phone locked. Ad Hoc distribution skips App Store review, and the operating system still refuses location access when the purpose string is missing.

## What players should be asked

| Platform | Prompt | Recommendation |
| --- | --- | --- |
| iOS | While using the app | Required. Purpose: other players can see where you are during a match. |
| iOS | Always | Required for a locked phone. iOS shows this as a follow-up to "Allow While Using App". |
| Android | Precise location | Required. Coarse location is too blunt for a hunt. |
| Android | Allow all the time | Required for a locked phone. Android 11 and later hides this choice in Settings after the first allow. |
| Android | Notifications | Required. The background location service runs as a foreground service and must show a notification. |

Expected native results after the application agent prebuilds:

- `NSLocationWhenInUseUsageDescription`
- `NSLocationAlwaysAndWhenInUseUsageDescription`
- `NSLocationAlwaysUsageDescription`
- `UIBackgroundModes` contains `location`
- `ITSAppUsesNonExemptEncryption` is false, from `ios.config.usesNonExemptEncryption`
- Android manifest contains `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, and `FOREGROUND_SERVICE_LOCATION`

`usesNonExemptEncryption: false` matches an app whose only encryption is ordinary HTTPS. If the game adds its own cryptography, the application agent needs to change this before shipping.

## Accuracy

During an active match, watch location at high accuracy. In a lobby, balanced accuracy is enough and spends less battery. The game agent owns that call. Background updates need `requestBackgroundPermissionsAsync()` after foreground permission is granted.

Players should expect the iOS location indicator and a persistent Android notification for the whole match. Those mean the service is running. Low Power Mode on iOS can defer background location, so the install notes ask players to charge the phone and leave Low Power Mode off during the match.

## Add a permission only when a feature reads that sensor

Camera, photo library, microphone, contacts, motion, Bluetooth, and push notifications are omitted. Each one adds a prompt players must accept before the game is usable. Add the matching Expo plugin when the game actually uses that sensor, with a sentence that names the match action ("take a photo to confirm a tag"), and add nothing else.

## Install-time notes that follow from these permissions

- iPhone: choose Allow While Using App, then Always Allow when it is offered. Allow Once ends the hunt at the next lock.
- Android: allow precise location, then Allow all the time, then notifications. Leaving the notification in place keeps the service running.
- Browser fallback: geolocation works on the HTTPS Vercel site while the tab is open and the screen is on. Mobile browsers do not provide the background location this native config requests. The browser build is the fallback for a phone that cannot install the app.
