# HUNT

HUNT is an outdoor infection game. One person hosts a boundary. Everyone else joins with a six-character code or a link. Hunters chase runners in the real world. A tag is a physical touch that the runner confirms on their phone. That runner becomes a hunter, and the hunt continues.

iOS, Android, and the browser share one room. The database decides roles, tags, the timer, and which coordinates each phone may receive. The phone shows that result and uploads GPS.

The live site is [https://fvumanhunt.vercel.app](https://fvumanhunt.vercel.app).

## How a match works

The host drops a boundary on the map and sets the hunter count, the head start, and the length. The defaults are 5 hunters, up to 50 players, a 200 m boundary, a 2 minute head start, and a 25 minute hunt.

Every hunter and runner needs a fresh GPS fix before the host can start. A referee is exempt.

During the head start, hunters see each other. Runner positions stay hidden, so runners can scatter.

When the head start ends, hunters see the live position of every runner and every other hunter. Runners see fellow runners, plus a distance band for the nearest hunter:

| On screen | Meaning |
| --- | --- |
| Safe | Farther than 80 m |
| Nearby | 80 m or closer |
| Danger | 50 m or closer |
| Critical | 25 m or closer |

The band has no arrow and no hunter coordinate. A fix older than about 15 seconds, or worse than 50 m of accuracy, is marked stale. A player who has not checked in for about 20 seconds is marked offline.

Phones send a fix about every 4 seconds. While the hunt is running, each phone asks for a new game state about every 3 to 4.5 seconds.

A hunter who is close enough sends a tag request. The server checks that both people are in the match, that their roles are still hunter and runner, that the match is active, and that both fixes are fresh and close enough. The runner confirms or disputes the touch. GPS never completes a tag on its own. If the fixes are too weak to support the touch, the request goes to the host for review.

A confirmed tag turns that runner into a hunter in the same database transaction. Their map switches to the hunter view, the counts update on every phone, and the match keeps going. Hunters win when no runners remain. Runners win when time runs out and at least one runner is still human.

Anyone can pause. The host or a referee resumes. The server clock holds the timer while the game is paused.

Create and join both ask for tracking consent before anyone enters the room. After the head start, hunters see live runner locations. Runners never receive hunter coordinates, directions, or trails.

## Play

Open the site or the installed app and allow location.

- **Host** sets the boundary, agrees to the safety rules and the tracking disclosure, then shares the code or the QR code.
- **Join** with the six-character code. The same code works in the app and in the browser. An invitation looks like `https://fvumanhunt.vercel.app/join?code=ABC123`.
- On the web, leave the tab open and the phone unlocked. A locked browser can suspend GPS. The installed app can keep a location session going when the player allows Always on iOS or Allow all the time on Android. The operating system can still pause that session.

## Run it on your machine

```bash
npm install
cp .env.example .env
```

| Variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key. Keep the secret and service-role keys out of the app and out of Vercel. |
| `EXPO_PUBLIC_APP_URL` | HTTPS origin baked into invitation links and QR codes |
| `EXPO_PUBLIC_MAP_STYLE_URL` | Optional map style. The default is [OpenFreeMap](https://openfreemap.org) Bright. |

```bash
npm run check:env
npm start
```

`npm run web`, `npm run ios`, and `npm run android` open those platforms. Location permission and invitation links need a real HTTPS origin. A local `file://` page is not that check.

## Database

In the Supabase dashboard, open Authentication → Sign In / Providers and turn on **Anonymous sign-ins**.

**Empty project.** Run `supabase/deploy.sql` once in the SQL editor. It is migrations `0001` through `0010` in filename order. `npm run migrations:prepare` rebuilds that file. It can load the SQL into an empty local database. It does not change the live project.

**Project that already has migrations.** Paste only the files that are not applied yet, in order, once each. The live project already includes `0008_infection_live.sql`, `0009_reliability.sql`, and `0010_location_lock_order.sql`. Running an earlier file again fails or rolls a later fix backward. The exact paste steps for those three files are in [docs/GAMEPLAY.md](docs/GAMEPLAY.md).

`0010` takes a shared lock on the game row before a location write. Without it, a full lobby deadlocks because `get_game_state` locks the game row first and a location upload used to lock the player row first.

Precise coordinates live in `player_locations`. A player can read their own row. Other players' positions arrive only inside `get_game_state`, already filtered by role. Row-level security stays on. New games are forced to infection. Jail and power-up functions are still in the database so older rows still load. The create and play screens do not offer them.

Thirty phones on one Wi-Fi share one anonymous-sign-in quota. The default is 30 new anonymous users per hour from that IP, and the next sign-in returns HTTP 429. Raise `rate_limit_anonymous_users` before a dress rehearsal on the venue network. Session refresh uses a separate, larger bucket, so a phone that already signed in should refresh that session. See [docs/TEST_PLAN.md](docs/TEST_PLAN.md).

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build:web
```

`npm test` runs the database engine tests, the location unit tests, and an in-memory multiplayer harness. The harness checks game logic on this machine. Live latency comes from a run against Supabase, not from that harness.

## Ship the web app

Set `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `EXPO_PUBLIC_APP_URL` on the Vercel project before building. Expo inlines them, so a variable added after the build never reaches the site.

`vercel.json` builds with `npm run build:web` and publishes `dist`. The `/:path*` rewrite sends `/create`, `/join`, and `/join?code=ABC123` to `index.html`. Static files such as `/_expo` assets are served as files.

```bash
npx vercel
```

`scripts/deployment/` can export that site, deploy it, register iPhones, and build an Ad Hoc iOS app plus an Android APK. Each script prints its command and exits until the matching `HUNT_AUTHORIZE_*` variable is `1`. Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the order, and [docs/INSTALLATION.md](docs/INSTALLATION.md) for the message to send players.

The iOS bundle id and the Android package are both `com.huntgame.play`. Changing either one after people have installed the app creates a second app.

## Safety

Stay inside the agreed boundary. Roads, vehicles, water, cliffs, and private property are out. Tags are light, consensual contact. A bad GPS reading is a warning. It does not remove a player, and it does not create a tag. Leaving the boundary raises a warning. There is no automatic out-of-bounds penalty. If someone is told to leave a place, pause and walk out.

## Limits

- iPhone installs are Ad Hoc. Each phone is registered before the build, and a phone registered afterward needs a new build. Android is a signed APK. There is no App Store or Play Store listing.
- The server does not send remote push. A native build can raise a local notification on that phone. Whether it appears depends on the operating system.
- Map tiles come from OpenFreeMap, with the required attribution on the map. If the tile server is down, GPS status, tagging, and the timer still run.
- A player can spoof GPS. The other person still has to confirm the tag.
- The 4 second upload interval is a request to the operating system. Locked-screen tracking still has to be confirmed on a physical iPhone and a physical Android phone. The checklist is in [docs/BACKGROUND_LOCATION.md](docs/BACKGROUND_LOCATION.md).

Infection rules, the role-filtered location feed, tag confirmation, and a 30-player run have been exercised on the live database. Browser play, including a direct invitation link, has been exercised on the deployed site in mobile Chrome and Safari.

## Where to go next

| Doc | What it covers |
| --- | --- |
| [docs/GAMEPLAY.md](docs/GAMEPLAY.md) | Rules, who can see a location, and the SQL for migrations `0008`–`0010` |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Web deploy, Ad Hoc iOS, Android APK |
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | What players do on each kind of phone |
| [docs/BACKGROUND_LOCATION.md](docs/BACKGROUND_LOCATION.md) | GPS uploads and the device checklist |
| [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) | The list to walk before an event |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | Sign-in limits and the multiplayer harness |

`app/` holds the routes. `src/screens/` is the interface. `src/api/` calls the Supabase functions. `supabase/migrations/` is the database, in filename order.
