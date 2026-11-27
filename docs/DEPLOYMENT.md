# Deployment

Ship HUNT to 30 phones without App Store review and without a new paid service.

- iPhone: EAS internal distribution. On the paid Apple Developer Program this is an Ad Hoc build. Each iPhone is registered, then the provisioning profile allows only those UDIDs.
- Android: a release APK signed with one keystore, installed from a link.
- Browser: `expo export --platform web` uploaded to Vercel Hobby.
- Install page: the static site in `distribution/landing`, on its own Vercel project.

The Free Expo plan includes 15 Android and 15 iOS builds, a low-priority queue, and a 45-minute timeout. Confirm the current counts at [expo.dev/pricing](https://expo.dev/pricing) before you build. A re-sign counts as another iOS build. Large workers are outside the Free plan. Vercel Hobby hosts both sites at $0. Use the `*.vercel.app` hostname unless you already have a domain.

These commands are not run by this repository. `scripts/deployment/*` print the command and exit until you set the matching `HUNT_AUTHORIZE_*` variable to `1`.

## What is already in the app

The Expo config at `app.config.ts` already has:

- Bundle id and Android package `com.huntgame.play`. Keep both strings. Changing either one after players install creates a second app.
- `web.output` set to `single`, which is the static browser export.
- The `expo-location` plugin with background location, and `ITSAppUsesNonExemptEncryption` false.
- Public values read from `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_APP_URL`, and optional `EXPO_PUBLIC_MAP_STYLE_URL`. The project id is read from `EAS_PROJECT_ID`.

The root `eas.json` already has a `preview` profile with internal distribution and an Android APK. The build scripts pass `--profile preview`. Do not replace that file with `distribution/proposed/eas.json`. That proposed file is the reference profile. Merge the keys in `distribution/proposed/preview-profile.merge.json` into the existing `preview` object. The field that matters before a cloud build is `"environment": "preview"`. Without it, a cloud build does not load the EAS preview variables, and the binary ships with empty Supabase and app URLs.

Location details are in `distribution/proposed/PERMISSIONS.md`. The root `vercel.json` runs `npm run build:web`. These scripts do not use that file. They export with the Expo CLI and deploy the folder as its own Vercel project, and they deploy the install page as a second project.

Leave `package.json` and the game code alone. If the Expo CLI is not installed yet, the application agent installs it. `export-web.sh` stops when `node_modules/.bin/expo` is missing.

## One-time setup

Run these from the Expo app root.

```bash
npx --yes eas-cli@latest login
npx --yes eas-cli@latest whoami
npx --yes eas-cli@latest init
npx --yes vercel@latest login
npx --yes vercel@latest whoami
```

`eas init` prints the project id. `app.config.ts` reads it from `EAS_PROJECT_ID`. Put that id in the preview environment. Do not commit it if you also keep it in a local env file.

Create the preview variables before the cloud build and the web export. Use `sensitive` or `plaintext`. `secret` is not embedded into `EXPO_PUBLIC_` values. Set `EXPO_PUBLIC_APP_URL` to the HTTPS origin printed by the web deploy, with no path. Deploy the web app once, copy that origin, then build the native apps so invitation links match the live site.

```bash
npx --yes eas-cli@latest env:list preview
npx --yes eas-cli@latest env:set preview \
  --name EXPO_PUBLIC_SUPABASE_URL \
  --value <VALUE> \
  --visibility sensitive
npx --yes eas-cli@latest env:set preview \
  --name EXPO_PUBLIC_SUPABASE_ANON_KEY \
  --value <VALUE> \
  --visibility sensitive
npx --yes eas-cli@latest env:set preview \
  --name EXPO_PUBLIC_APP_URL \
  --value <VALUE> \
  --visibility plaintext
npx --yes eas-cli@latest env:set preview \
  --name EAS_PROJECT_ID \
  --value <VALUE> \
  --visibility plaintext
```

`EXPO_PUBLIC_MAP_STYLE_URL` is optional. The app config already falls back to the CARTO Dark Matter style.

## Register iPhones

Ad Hoc allows 100 iPhones per membership year. Removing a device does not return the slot until the membership renews. Register the phones that will play.

```bash
npx --yes eas-cli@latest device:create
```

Or, with the gate:

```bash
HUNT_AUTHORIZE_APPLE=1 scripts/deployment/register-apple-devices.sh
```

When the CLI asks how to register devices, choose **Website**. It prints a registration URL. Share that URL. One URL works for every iPhone. The player opens it in Safari on the phone they will play with, downloads the profile, and installs it from Settings → Profile Downloaded.

Copy the printed URL into `HUNT_DEVICE_REGISTRATION_URL`.

```bash
npx --yes eas-cli@latest device:list
npx --yes eas-cli@latest device:list --apple-team-id "$APPLE_TEAM_ID"
```

A device listed here is on Expo's list. Apple's developer portal receives the UDID when the next internal build or re-sign adds it to a provisioning profile. On a new or recently renewed membership, Apple can then take 24–72 hours before that device can be installed. Start this the day you get the roster, not the morning of the game.

If the website flow fails, connect the iPhone to a Mac, open Finder, click the phone, and click the line under the phone's name until the UDID is shown. Run `eas device:create` again and choose the manual entry.

## Create the iOS build

Run this after every phone you already know about is in `eas device:list`. The interactive build refreshes the Ad Hoc profile with that list.

```bash
npx --yes eas-cli@latest build \
  --platform ios \
  --profile preview \
  --wait \
  --message "HUNT ad hoc preview"
```

Gated script, cloud (returns the player install URL, uses one included iOS build):

```bash
HUNT_AUTHORIZE_BUILD=1 \
HUNT_AUTHORIZE_CLOUD_BUILD=1 \
HUNT_BUILD_MODE=cloud \
scripts/deployment/build-ios-adhoc.sh
```

Sign in with the Apple ID on the paid team when asked. Reuse an existing distribution certificate if one is offered. Let EAS create the Ad Hoc profile. Answer that the app uses only exempt encryption if the app's only encryption is HTTPS, which matches `usesNonExemptEncryption: false`.

When the build finishes, copy the **install page** URL into `HUNT_IOS_INSTALL_URL`. A URL that ends in `.ipa` is the archive. iPhones do not install an IPA from a bare file link. The install page URL is the one the iPhone button should open in Safari.

If provisioning fails immediately after a new device was added, Apple is still processing it. Wait, then run the same build command again. A failure before the compile starts is the one to retry. Watch the included build count so retries stay inside the free 15.

Find the URL again later:

```bash
npx --yes eas-cli@latest build:list \
  --platform ios \
  --build-profile preview \
  --distribution internal \
  --status finished \
  --limit 5
```

### Local iOS archive

This compiles on the Mac and does not use a cloud build. It still signs in to Apple. The IPA lands on disk. Players cannot install it until that IPA and a manifest are both available over HTTPS.

```bash
npx --yes eas-cli@latest build \
  --platform ios \
  --profile preview \
  --local \
  --output distribution/out/native/hunt.ipa \
  --message "HUNT ad hoc preview"
```

```bash
HUNT_AUTHORIZE_BUILD=1 HUNT_BUILD_MODE=local scripts/deployment/build-ios-adhoc.sh
```

Replace the tokens in `distribution/proposed/ios-ota-manifest.plist`, host the plist and the IPA over HTTPS, and set the iPhone button to:

```text
itms-services://?action=download-manifest&url=<https URL of the plist>
```

The plist URL is the `url=` parameter. The IPA URL lives inside the plist. Serve the plist as XML and the IPA as `application/octet-stream`. Prefer the Expo install page from the cloud build. That host is already included, and a large IPA may not fit a static file host.

### Unattended iOS retry

Use this only when an App Store Connect API key is already available. The interactive command above is the one to run for the event. `--refresh-ad-hoc-provisioning-profile` needs EAS CLI 19.1.0 or newer. `npx --yes eas-cli@latest` satisfies that. Without the flag, a non-interactive build reuses the previous device list.

```bash
npx --yes eas-cli@latest build \
  --platform ios \
  --profile preview \
  --non-interactive \
  --refresh-ad-hoc-provisioning-profile \
  --wait \
  --message "HUNT ad hoc preview"
```

Optional key variables, kept outside git: `EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`.

## Create the Android APK

```bash
npx --yes eas-cli@latest build \
  --platform android \
  --profile preview \
  --wait \
  --message "HUNT signed APK"
```

```bash
HUNT_AUTHORIZE_BUILD=1 \
HUNT_AUTHORIZE_CLOUD_BUILD=1 \
HUNT_BUILD_MODE=cloud \
scripts/deployment/build-android-apk.sh
```

`preview` sets `android.buildType` to `apk` and `distribution` to `internal`. The first build asks EAS to generate a keystore. Accept it. Every later APK must use the same keystore, or Android will refuse to update the installed app.

Copy the https APK URL, or the Android build page URL, into `HUNT_ANDROID_INSTALL_URL`.

Download a keystore backup and store it outside the repository:

```bash
npx --yes eas-cli@latest credentials --platform android
```

Local APK, no cloud build:

```bash
npx --yes eas-cli@latest build \
  --platform android \
  --profile preview \
  --local \
  --output distribution/out/native/hunt.apk \
  --message "HUNT signed APK"
```

```bash
HUNT_AUTHORIZE_BUILD=1 HUNT_BUILD_MODE=local scripts/deployment/build-android-apk.sh
```

A local keystore is the backup path when you do not want the key stored by EAS. The primary path is the remote keystore above.

```bash
HUNT_AUTHORIZE_KEYSTORE=1 scripts/deployment/create-android-keystore.sh
```

That writes `$HOME/.hunt/hunt-upload.keystore`. The shape for pointing the preview profile at it is `distribution/proposed/credentials.android.example.json`. Fill a copy outside the repo, set `credentialsSource` to `local`, and do not commit the password.

## Late device registration and re-signing

1. The late player opens the same registration URL and installs the profile.
2. Confirm the UDID with `eas device:list`.
3. Re-sign the existing cloud archive. This uses one included iOS build and does not recompile the app.

```bash
npx --yes eas-cli@latest build:resign \
  --platform ios \
  --target-profile preview \
  --source-profile preview \
  --wait
```

To target one archive:

```bash
npx --yes eas-cli@latest build:resign \
  --platform ios \
  --target-profile preview \
  --source-profile preview \
  --id "$HUNT_IOS_BUILD_ID" \
  --wait
```

```bash
HUNT_AUTHORIZE_BUILD=1 \
HUNT_AUTHORIZE_CLOUD_BUILD=1 \
scripts/deployment/resign-ios.sh
```

4. The command prints a **new** install URL. The old iPhone link still excludes the new phone. Put the new URL in `HUNT_IOS_INSTALL_URL`, regenerate the install page, and deploy that page again.
5. If the re-sign fails immediately, Apple is still processing the UDID. Run the same command later. Batch every late phone into one re-sign.

`eas build:resign` applies to an archive EAS already has. A `--local` IPA is not that archive. After a local-only build, run the local iOS build again once the new device is registered, then update the manifest.

## Browser fallback

`web.output` should be `"single"` so the export is one `index.html` plus assets, with no server. The proposed config sets that. If the game already chose `"static"`, keep it and deploy the same folder. If it chose `"server"`, this static upload is the wrong host.

Export embeds `EXPO_PUBLIC_` values at export time. The default script runs the export inside the preview environment:

```bash
scripts/deployment/export-web.sh
```

Underlying command, from the Expo app root:

```bash
npx --yes eas-cli@latest env:exec preview \
  "npx expo export --platform web --output-dir <absolute-path-to>/distribution/out/web"
```

To export with variables already in the shell instead:

```bash
HUNT_WEB_EXPORT_FROM=shell scripts/deployment/export-web.sh
```

Deploy to Vercel. `--prod` assigns the stable project URL. It does not submit an app. The first authorized run creates the project when you pass `--create-if-missing`. Reuse the same `HUNT_WEB_PROJECT_NAME` after that so the URL stays put. The script copies the export outside the git repo first, because `distribution/out/` is gitignored and the CLI would otherwise skip it.

```bash
HUNT_AUTHORIZE_DEPLOY=1 \
HUNT_WEB_PROJECT_NAME="<name-you-choose>" \
scripts/deployment/deploy-web.sh
```

```bash
npx --yes vercel@latest deploy <staged-dir> \
  --prod \
  --yes \
  --project "$HUNT_WEB_PROJECT_NAME" \
  --create-if-missing
```

Add `--scope "$HUNT_VERCEL_SCOPE"` when the project lives on a team. Copy the https URL into `HUNT_WEB_PLAY_URL`.

`distribution/proposed/vercel.web.json` is the alternate where Vercel itself runs `expo export`. Copy it to an Expo-app Vercel project as `vercel.json`. Do not drop it onto the Next.js app.

## Install page

Blank URLs stay disabled. The renderer rejects placeholder hosts, raw IP addresses, a bare `.ipa` on the iPhone button, and an `.aab` on the Android button.

```bash
HUNT_IOS_INSTALL_URL="<url printed by the iOS build>" \
HUNT_ANDROID_INSTALL_URL="<url printed by the Android build>" \
HUNT_WEB_PLAY_URL="<url printed by the web deploy>" \
HUNT_DEVICE_REGISTRATION_URL="<url printed by eas device:create>" \
scripts/deployment/render-landing-config.sh
```

That writes gitignored `distribution/landing/config.local.js`. Deploy:

```bash
HUNT_AUTHORIZE_DEPLOY=1 \
HUNT_LANDING_PROJECT_NAME="<name-you-choose>" \
scripts/deployment/deploy-landing.sh
```

Send players the URL that command prints. Deploy again to the same project name after a re-sign so the page they already have picks up the new iPhone link. The page sends `Cache-Control: no-cache`. Refresh it on a phone before you tell the group it is ready.

`scripts/deployment/print-commands.sh` prints this command list and does not run it.

## Environment variable checklist

Set these in the shell. Copy names from `distribution/env.example`. Do not commit values.

| Variable | When |
| --- | --- |
| `HUNT_AUTHORIZE_BUILD=1` | Any native build script |
| `HUNT_AUTHORIZE_CLOUD_BUILD=1` | Cloud build or iOS re-sign |
| `HUNT_BUILD_MODE` | `local` or `cloud` |
| `HUNT_AUTHORIZE_APPLE=1` | Device registration script |
| `HUNT_AUTHORIZE_DEPLOY=1` | Either Vercel deploy |
| `HUNT_AUTHORIZE_KEYSTORE=1` | Optional local keystore script |
| `HUNT_EXPO_DIR` | Expo app is not the repo root |
| `APPLE_TEAM_ID` | Filter `eas device:list` |
| `HUNT_IOS_BUILD_ID` | Re-sign one archive |
| `HUNT_IOS_INSTALL_URL` | After the iOS build prints it |
| `HUNT_ANDROID_INSTALL_URL` | After the Android build prints it |
| `HUNT_WEB_PLAY_URL` | After the web deploy prints it |
| `HUNT_DEVICE_REGISTRATION_URL` | After `eas device:create` prints it |
| `HUNT_EVENT_LABEL` | Optional install-page heading |
| `HUNT_WEB_PROJECT_NAME` | Browser Vercel project |
| `HUNT_LANDING_PROJECT_NAME` | Install-page Vercel project |
| `HUNT_VERCEL_SCOPE` | Optional Vercel team slug |
| `HUNT_WEB_EXPORT_FROM` | `eas` (default) or `shell` |
| `EXPO_TOKEN` | Optional. `eas login` is enough for a build you start |
| `EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID` | Optional unattended iOS |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project URL. EAS `preview`, and the shell for a local build |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key only. Never the service role key |
| `EXPO_PUBLIC_APP_URL` | HTTPS origin of the web deploy, no trailing path |
| `EXPO_PUBLIC_MAP_STYLE_URL` | Optional. The app has a CARTO Dark Matter default |
| `EAS_PROJECT_ID` | Id printed by `eas init`. `app.config.ts` reads this |

Local EAS builds receive plaintext and sensitive preview variables. They do not receive secret variables. Put those in the shell if a local build needs them.

## Native permissions

See `distribution/proposed/PERMISSIONS.md`. The install steps in `docs/INSTALLATION.md` match those prompts: iOS Always, Android Allow all the time, and the browser limited to a visible tab.

## When something fails

| What you see | What to do |
| --- | --- |
| Provisioning fails right after a new UDID | Apple is still processing the device. Wait and run the same build or re-sign. On a new membership this can take 24–72 hours. |
| iPhone says it cannot install | That UDID was not in the profile. Register, re-sign, update `HUNT_IOS_INSTALL_URL`, redeploy the install page. |
| Install tapped in Chrome on iPhone | Open the install page in Safari. |
| App icon closes immediately | Settings → General → VPN & Device Management → Trust. |
| Android "app not installed" on a second APK | The signing key changed. Install the APK from the original keystore, or uninstall only after you accept losing the old app. |
| APK is actually an AAB | Rebuild with the `preview` profile. `buildType` is `apk`. |
| Web build has an empty API address | Export again with `eas env:exec preview`, or with the variables in the shell. |
| Free-queue wait is too long | One cloud iOS build is what produces the hosted install page. Start it as soon as the known roster is registered. |
| Expo asks for a payment method | Stop. Stay on the Free plan. |
