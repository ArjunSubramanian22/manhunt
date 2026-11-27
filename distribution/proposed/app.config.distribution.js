/**
 * Proposed Expo config for internal distribution.
 *
 * This file is not the app config. Merge it into the Expo app config after
 * review. When a key already exists, keep the game's value. Replace every
 * REPLACE_WITH_* and REPLACE_AFTER_* string before the first native build.
 *
 * web.output "single" is the zero-server browser fallback: one index.html,
 * hosted as static files. If the game already selected "static" or "server",
 * keep that choice and follow the matching note in docs/DEPLOYMENT.md.
 *
 * Icon paths are intentionally omitted. The application owns its assets.
 */

const locationWhenInUse =
  "HUNT uses your location during a match so other players can see where you are.";

const locationAlways =
  "HUNT uses your location in the background during a match so other players can still see you while your phone is locked.";

const distributionConfig = {
  name: "HUNT",
  slug: "hunt",
  scheme: "hunt",
  version: "1.0.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "REPLACE_WITH_IOS_BUNDLE_ID",
    buildNumber: "1",
    supportsTablet: true,
    config: {
      usesNonExemptEncryption: false,
    },
  },
  android: {
    package: "REPLACE_WITH_ANDROID_APPLICATION_ID",
    versionCode: 1,
  },
  web: {
    bundler: "metro",
    output: "single",
  },
  plugins: [
    [
      "expo-location",
      {
        locationWhenInUsePermission: locationWhenInUse,
        locationAlwaysAndWhenInUsePermission: locationAlways,
        locationAlwaysPermission: locationAlways,
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
  ],
  extra: {
    eas: {
      projectId: "REPLACE_AFTER_EAS_INIT",
    },
  },
};

module.exports = {
  distributionConfig,
  locationWhenInUse,
  locationAlways,
};
