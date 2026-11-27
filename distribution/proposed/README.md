# Proposed shared configuration

These files are inactive. Copying them is a review step for the integration agent. The deployment scripts do not copy them and do not edit the Expo app, `package.json`, or the Next.js app.

## Merge map

The repository already has an `eas.json` and `app.config.ts`. Do not overwrite them.

| File | Action |
| --- | --- |
| `preview-profile.merge.json` | Merge these keys into the existing `build.preview` object. `"environment": "preview"` is the one cloud builds need in order to embed the preview variables. |
| `eas.json` | Reference profile if the app has no `eas.json` yet. This repository already has one. Copying this file over it would drop the `development` and `production` profiles. |
| `app.config.distribution.js` | Reference only. `app.config.ts` already has `com.huntgame.play`, `web.output: "single"`, and the location plugin. Do not overwrite those with the placeholder ids in this file. |
| `vercel.web.json` | Use only if a Vercel project builds the Expo app itself. Copy it to that project's root as `vercel.json`. Leave the Next.js app's config untouched. The default deploy path is `scripts/deployment/deploy-web.sh`, which uploads a finished `expo export` and does not need this file at the repository root. |
| `gitignore.append` | Append any missing lines to the Expo app `.gitignore`. |
| `ios-ota-manifest.plist` | Fallback template for hosting an IPA yourself. The primary iPhone install path is the URL printed by `eas build`. Replace the `__HTTPS_IPA_URL__`, `__IOS_BUNDLE_ID__`, and `__IOS_BUILD_NUMBER__` tokens only after a real IPA URL exists. |
| `credentials.android.example.json` | Shape for a local Android keystore. The primary path keeps `credentialsSource` at `remote` and lets EAS store the keystore. Do not fill this example with a real password inside the repository. |
| `PERMISSIONS.md` | Recommendations for the location plugin. The plugin block itself is in `app.config.distribution.js`. |

## Profile contract

`preview` is a standalone internal build:

- `distribution` is `internal`. On a standard paid Apple Developer account, iOS uses Ad Hoc provisioning. Enterprise provisioning is left unset.
- `developmentClient` is false and the iOS configuration is Release, so the JavaScript bundle is inside the binary. Players do not run a dev server.
- Android `buildType` is `apk`, so the file can be installed without Play Store review.
- `autoIncrement` is false. Bump `ios.buildNumber` and `android.versionCode` in the app config when you intentionally ship a second binary.
- `channel` is `preview`. That label does not publish an over-the-air update. Tomorrow's build runs from the embedded bundle.
- `environment` is `preview`. Cloud builds embed variables from that EAS environment.
- `credentialsSource` is `remote`. The Android signing key stays in EAS so every APK is signed by the same key.
- No submit profile is defined. Store submission is outside this event.

The scripts invoke `npx --yes eas-cli@latest`, which is new enough for `--refresh-ad-hoc-provisioning-profile` (EAS CLI 19.1.0). The root `eas.json` asks for CLI 16 or newer, so that flag is not blocked.

## Bundle identifiers

`app.config.ts` uses `com.huntgame.play` for both iOS and Android. Keep that pair. Changing either value after players install creates a second app and, on iOS, a new provisioning profile.

`app.config.ts` reads `EAS_PROJECT_ID` from the environment. `eas init` prints the id. Store it in the preview environment. The placeholder inside `app.config.distribution.js` is not the live value.
