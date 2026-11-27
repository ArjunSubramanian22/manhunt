# Release checklist

Thirty players, one paid Apple Developer account, no App Store review, no Play Store review, and no new paid infrastructure. Ad Hoc covers the iPhones (the account allows 100 per membership year). Android is a signed APK. The browser game and the install page are two static Vercel projects on the Hobby plan.

Do not start a cloud build, device registration, or Vercel deploy from an unattended agent. The scripts stay idle until you set the matching `HUNT_AUTHORIZE_*` variable to `1`.

## Before anyone is invited

- [ ] Confirm the Expo account is on the Free plan and the next build will not ask for a card. Included quota is published at [expo.dev/pricing](https://expo.dev/pricing): 15 Android and 15 iOS builds, low-priority queue, 45-minute timeout. A re-sign counts as another iOS build. Leave the worker size unset.
- [ ] If this Apple Developer membership is new or was just renewed, start tonight. Apple can take 24–72 hours to process a device the first time it is added to a profile. Registration alone does not start that clock. The first internal build or re-sign does.
- [ ] `com.huntgame.play` is still the iOS bundle id and the Android package.
- [ ] The existing `preview` profile in `eas.json` now includes `"environment": "preview"` from `distribution/proposed/preview-profile.merge.json`. The rest of that file was not replaced.
- [ ] `npx --yes eas-cli@latest init` has been run, and `EAS_PROJECT_ID` in the preview environment is the id it printed.
- [ ] `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are the real Supabase values, visibility `sensitive`.
- [ ] `expo-location` background settings in `app.config.ts` match `distribution/proposed/PERMISSIONS.md`.

## Registration window

Send the install page as soon as the registration URL exists, before the native builds exist. Players can register while the buttons for downloads stay off.

- [ ] `npx --yes eas-cli@latest login` and `npx --yes vercel@latest login` on the account that will ship the game.
- [ ] `HUNT_AUTHORIZE_APPLE=1 scripts/deployment/register-apple-devices.sh`
- [ ] Choose **Website** in the device prompt. Copy the printed URL into `HUNT_DEVICE_REGISTRATION_URL`.
- [ ] Render and deploy the landing page (`scripts/deployment/render-landing-config.sh`, then `HUNT_AUTHORIZE_DEPLOY=1` with `HUNT_LANDING_PROJECT_NAME` set).
- [ ] Open the printed landing URL on a phone. **Register this iPhone** is on. The download buttons are off.
- [ ] Text the landing URL to iPhone players. Ask them to register the phone they will play with, in Safari.
- [ ] `npx --yes eas-cli@latest device:list` shows every expected iPhone before you build. Android players are not in this list.

## Browser fallback

Do this before the native builds. `app.config.ts` embeds `EXPO_PUBLIC_APP_URL` at build time, and that value should be the origin this deploy prints.

- [ ] `scripts/deployment/export-web.sh` from a machine that can see the preview environment.
- [ ] `HUNT_AUTHORIZE_DEPLOY=1 HUNT_WEB_PROJECT_NAME="<name>" scripts/deployment/deploy-web.sh`
- [ ] Copy the https origin into `EXPO_PUBLIC_APP_URL` in the EAS preview environment, and the full URL into `HUNT_WEB_PLAY_URL`.
- [ ] Open the deployed site on a phone over HTTPS and confirm it asks for location. A local `index.html` file is not that check.

## One build of each native app

Collect the roster first so one iOS build includes every phone you already know about. Supabase URL, anon key, app URL, and `EAS_PROJECT_ID` are already in the preview environment, and the preview profile's `environment` field is `preview`.

- [ ] `HUNT_AUTHORIZE_BUILD=1 HUNT_AUTHORIZE_CLOUD_BUILD=1 HUNT_BUILD_MODE=cloud scripts/deployment/build-ios-adhoc.sh`
- [ ] If provisioning fails immediately on a new device, wait for Apple and run that same command again. Check the Expo usage page so a retry loop does not exhaust the 15 included iOS builds.
- [ ] Copy the install **page** URL into `HUNT_IOS_INSTALL_URL`. A URL ending in `.ipa` is the archive, and the iPhone button rejects it.
- [ ] `HUNT_AUTHORIZE_BUILD=1 HUNT_AUTHORIZE_CLOUD_BUILD=1 HUNT_BUILD_MODE=cloud scripts/deployment/build-android-apk.sh`
- [ ] When asked to generate an Android keystore, accept it and reuse it. Download a backup with `npx --yes eas-cli@latest credentials --platform android` and store it outside the repository.
- [ ] Copy the https APK or Android build-page URL into `HUNT_ANDROID_INSTALL_URL`.

## Publish the full install page

- [ ] Re-run `scripts/deployment/render-landing-config.sh` with all four URLs.
- [ ] `HUNT_AUTHORIZE_DEPLOY=1` deploy the landing page again to the **same** `HUNT_LANDING_PROJECT_NAME`.
- [ ] Refresh the landing page on a phone. All four buttons that should be live are on, and each opens the URL you pasted.

## Smoke test before the group text

- [ ] One registered iPhone installs, trusts the developer, and shows the location prompt.
- [ ] One Android phone installs the APK, gets precise location, and can set **Allow all the time**.
- [ ] The browser game on a phone asks for location over HTTPS.
- [ ] An iPhone that was **not** registered cannot install. That is the check that Ad Hoc is in effect.

## Tomorrow morning, late phones

Batch the stragglers into one re-sign. One re-sign per person spends the iOS quota one build at a time.

- [ ] Late players open **Register this iPhone** on the same page.
- [ ] `eas device:list` shows the new UDIDs.
- [ ] `HUNT_AUTHORIZE_BUILD=1 HUNT_AUTHORIZE_CLOUD_BUILD=1 scripts/deployment/resign-ios.sh`
- [ ] Put the **new** install URL in `HUNT_IOS_INSTALL_URL`, render, and redeploy the landing page.
- [ ] The late phone installs from the refreshed iPhone button. Phones that already installed can keep the existing app.

## During the game

- [ ] Players with a locked phone still appear. If they do not, they still have "While Using" or "Allow only while using the app".
- [ ] Android location notifications are still visible.
- [ ] Someone who cannot install uses **Play in Browser** with the screen on.

## After

- [ ] Leave the Ad Hoc profile in place. It expires in up to 12 months and does not affect a one-day event.
- [ ] Keep the Android keystore backup. Losing it means the next APK cannot update the installed app.
- [ ] The install page is unlisted. Anyone with the Android URL can install the APK. iPhone install still requires a registered UDID.
