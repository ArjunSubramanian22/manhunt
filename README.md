# HUNT

HUNT is a phone-based outdoor manhunt game. iOS, Android, and the browser join the same rooms. The database decides tags, jailbreaks, timers, and who is allowed to see a location. Phones only display that result.

## Play tomorrow

1. Create a Supabase project.
2. In Authentication → Sign In / Providers, turn on **Anonymous sign-ins**.
3. On a new project, run `supabase/deploy.sql` once in the SQL editor. It is `0001_schema.sql` through `0005_members_rls.sql` in order. On the project that already has `0001`–`0004`, run only `supabase/migrations/0005_members_rls.sql`. Do not run the earlier files again.
4. Copy the project URL and the **publishable** key. Do not put a secret or service-role key in the app or on Vercel.
5. Create `.env` from `.env.example` and set:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `EXPO_PUBLIC_APP_URL` to the HTTPS Vercel address
6. Deploy the web app, then build the native apps with that same URL baked in.

Web is the fallback if a native build is not on someone's phone yet. The QR code opens the website. The six-character code works in the app and the browser.

## Web on Vercel

`vercel.json` builds with `npm run build:web` and publishes `dist`. Set the three `EXPO_PUBLIC_*` variables in the Vercel project **before** the build. Expo inlines them at build time.

```bash
npx vercel
```

Use the production HTTPS URL. Location and installation of the native apps both require HTTPS.

## iOS, Ad Hoc

A paid Apple Developer account can install HUNT without App Store review, but every iPhone must be registered **before** the build.

```bash
npm install -g eas-cli
eas login
eas init
```

`eas init` writes the EAS project id into `app.config.ts` (`extra.eas.projectId`). Then:

```bash
eas device:create
eas build -p ios --profile production
```

`eas.json` uses `distribution: internal`, which is Ad Hoc. Open the install link on each registered iPhone. After the build exists, adding another phone requires a new build.

The bundle id is `com.huntgame.play`.

## Android APK

```bash
eas build -p android --profile production
```

The production profile builds an APK, not a Play Store bundle. Download it and send the file. People need to allow installs from the browser or files app.

## Local check

```bash
npm install
npm test
npm run typecheck
npm run lint
npm run build:web
npm start
```

`npm run icons` redraws the app icon if you change `scripts/generate-icons.mjs`.

## How a game runs

- The host sets a boundary, a jail, hunter count, head start, duration, and ping interval. Defaults are 50 players, 5 hunters, a 200 m boundary, a 25 minute hunt, a 2 minute head start, a 90 second ping, and a 35 m uncertainty circle.
- Classic: tagged runners go to jail. A free runner inside the jail holds Jailbreak for the configured time. The server checks a fresh fix for the whole hold.
- Infection: a confirmed tag turns that runner into a hunter. There is no jail.
- Hunters see one shared approximate circle per ping. The circle is stored once and reused. It is offset from the sample but still contains that sample.
- Runners see only Safe, Near, Warning, Danger, or Unknown. They do not get hunter coordinates or a direction.
- A tag is a request. The runner confirms or disputes it. GPS only checks that the two fixes are not absurdly far apart.
- Anyone can pause. The host or a referee resumes. Timers, pings, tags, and jailbreaks freeze from the server clock.
- The hunt keeps running if the host locks their phone. The next phone that asks for state advances the clock.

## Safety

Stay off roads and out of vehicles, water, and private property. Tags are light contact with consent. Bad GPS never eliminates someone by itself. There is a 30 second boundary warning and no automatic out-of-bounds penalty.

On the web, leave the page open and the phone unlocked. Safari does not provide reliable background GPS or vibration. The native app can keep a location session in the background when the person allows Always / background location, but the operating system can still stop it.

## What is not done

- No App Store or Play Store listing.
- No animated route replay, accounts, or social feed.
- Remote push is not sent from a server. Native builds store a push token and raise local notifications from the phone. Delivery depends on the OS.
- EAS builds were not produced in this workspace. They need your Apple team and a machine with enough disk for the native build.
- Map tiles come from OpenFreeMap Bright (OpenStreetMap streets, buildings, and landmarks). The map shows the required attribution. Native maps run MapLibre inside a WebView so Android does not need a Google Maps key. If that CDN fails, use the GPS buttons; tagging and the timer still work.
- A player can spoof GPS. The tag still needs the other person to confirm.
- This was tested with a local Postgres engine (create, join, hide raw coordinates, shared pings, tags, jailbreak, pause, infection, approval, rematch) plus TypeScript, lint, and a web export. It was not playtested on 30 physical phones.

## Database notes

`player_locations` is the only precise fix, one row per player. Clients can read their own row. Opponent coordinates are returned only through `get_game_state`, and only as approximate circles or same-team markers. Referees can see fixes for safety. Security-definer functions use a fixed `search_path` and check `auth.uid()`. Abandoned lobbies expire, paused games cancel after two hours, and precise fixes are deleted after 24 hours.
