# Installing HUNT

Players use one install page. iPhone installs a direct build, Android installs a signed APK, and the browser game is the fallback when a phone cannot install either file. None of these paths go through App Store or Play Store review.

The page stays dark, with four buttons:

- Download for iPhone
- Download for Android
- Play in Browser
- Register this iPhone

A button stays off until the organizer pastes a real URL. There is no placeholder download.

## iPhone

1. Open the install page in Safari. Chrome and in-app browsers on iPhone cannot install this build.
2. Tap **Register this iPhone**. Download the profile, open Settings, tap **Profile Downloaded**, and install it. Enter the phone passcode when asked. Do this on the phone you will play with. A registration completed on a laptop does not count.
3. Wait until **Download for iPhone** switches on, then tap it and confirm the install prompt.
4. Open Settings → General → **VPN & Device Management**. On older iOS the row is **Profiles & Device Management**. Select the developer certificate and tap Trust.
5. Open HUNT. Allow location. Choose **Allow While Using App**. If iOS later offers **Always Allow**, choose that so the match continues while the phone is locked. Leave Low Power Mode off, and start with a charged battery.

A phone that registers after the iOS build was signed cannot install that build. Tell the organizer. They re-sign once for the late phones and send the same page again. Refresh the page and use the new iPhone button.

If the home screen icon opens and then closes, the developer certificate is still untrusted. Repeat step 4.

## Android

1. Tap **Download for Android** and open the downloaded APK.
2. If Android blocks it, allow installs from the browser you used (Chrome: Settings → Apps → Chrome → Install unknown apps), then open the APK again from the download notification.
3. If Play Protect warns about an unrecognized app, continue the install. This file is signed for the game and is not listed in the Play Store.
4. Open HUNT. Allow precise location. Android then asks you to set location to **Allow all the time** in Settings. Allow notifications, and leave the location notification in place. That notification is the background service. Dismissing the service stops tracking when the phone locks.

An "app not installed" error after a second APK usually means the new file was signed by a different key. Ask the organizer before uninstalling. Uninstall only if they say the signing key changed.

## Browser

1. Tap **Play in Browser**. The site is served over HTTPS.
2. Allow location when the browser asks.

The browser can see the phone only while that tab is open and the screen is on. It is the right path for a phone that cannot install the native app, including a managed iPhone that blocks direct installs. For the full match, use the installed app.

## Message you can send

Replace the angle-bracket line with the install-page URL `vercel` prints. Leave the rest.

```text
HUNT install: <paste the landing page URL>

iPhone: open that link in Safari, tap Register this iPhone, install the profile, then come back when Download for iPhone switches on. After install, Settings → General → VPN & Device Management → Trust.

Android: open the same link and tap Download for Android. Allow the APK install, then set location to Allow all the time.

If you cannot install, tap Play in Browser. Bring a charged phone, and leave Low Power Mode off.
```

Organizer commands, signing, and late-device re-signing are in [DEPLOYMENT.md](DEPLOYMENT.md). The timed list is in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).
