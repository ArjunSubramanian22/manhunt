# HUNT multiplayer test plan

Checked against Supabase docs on 2026-11-27. This is the harness the game API plugs into. It does not ship in the app, and it does not migrate or delete data.

## Tomorrow, before anyone opens the app

Thirty phones on the venue Wi-Fi share one public IP. Supabase anonymous sign-in allows **30 requests per hour from that IP**, and the burst size is also 30.

That means:

- The 30th new anonymous user is the last one that hour.
- A dress rehearsal, a retry, or a reconnect that calls anonymous sign-in again returns HTTP 429.
- The bucket refills at about one sign-in every two minutes. A rehearsal 30 minutes before the game leaves about 15 sign-ins.
- Session refresh is a different bucket (the token endpoint): 150 requests per 5 minutes, burst 30. Reconnect has to refresh the existing session.

Do one of these before the first test from the venue network:

1. In Authentication, Rate Limits, raise `rate_limit_anonymous_users` to at least 200. The burst capacity becomes 200 as well.
2. Or pre-create the accounts and have the adapter use `mode: "preprovisioned"`. Do not call anonymous sign-in for those users.

Leave the bucket alone after that. Built-in auth email is capped at 2 messages per hour, so magic links will not seat 30 people. Phones on cellular data have their own public IPs and their own buckets. The limit is the shared Wi-Fi.

Also wake the Supabase project the morning of the game. Free projects pause after 7 days without activity.

## What the harness is

A TypeScript simulator of 30 and 50 independent players. It generates GPS routes, joins rooms together, tags, disputes, pauses, drops connections, and writes a PASS/FAIL report with latency and error rates.

The game API is behind `ManhuntBackend` in `tests/multiplayer/adapter.ts`. Method names are operations, not database functions. The in-memory backend implements the contract so the suite runs before the API exists. `UnimplementedBackend` is the compile-time checklist: adding a method to the interface fails the build until both backends have it.

Owned paths:

- `tests/multiplayer/`
- `tests/security/`
- `scripts/load-test/`
- `docs/TEST_PLAN.md`

The harness does not modify app code or migrations. The default target is in memory. It never deletes users or rooms. A remote run creates them and leaves them there, so the adapter has to point at a disposable project.

## Run

From the repo root:

```bash
node --import ./scripts/load-test/register.mjs scripts/load-test/run.ts --profile all
```

Node may print one warning that the package is not marked `"type": "module"`. The Next app owns `package.json`. The suite still runs. Exit code is 0 on PASS and 1 on FAIL.

Reports:

- `scripts/load-test/out/report.md`
- `scripts/load-test/out/report.json`

The first line of the markdown report is `Overall: PASS` or `Overall: FAIL`. Stdout starts with `HARNESS PASS` or `HARNESS FAIL`.

| Profile | What it proves |
| --- | --- |
| `all` | Every profile below. This is the pre-integration check. |
| `game-night` | 30 sessions, 5 hunters, 25 runners, simultaneous join, movement, reveals, confirm, dispute, jailbreak, pause, resume, disconnect, reconnect, presence timeout, timer, both victories, rematch. Plus route math and authoritative tags. |
| `stress-50` | 50 pre-provisioned clients, simultaneous join, 20 ticks of movement, reveals, and tag attempts. |
| `races` | Parallel joins (30 and 50), same-user join, duplicate tags, confirms, jailbreaks, pause versus tag, reconnect, timer, rematch. |
| `auth` | 30-per-hour anonymous bucket, token burst of 30, refresh rotation, and the auth-failure report. |
| `security` | Unauthorized location, unauthorized room, role escalation, duplicate tags, stale GPS, game-state probes. |

Useful flags:

```bash
node --import ./scripts/load-test/register.mjs scripts/load-test/run.ts \
  --profile stress-50 \
  --seed 20261128 \
  --location-ms 1000 \
  --reveal-ms 5000 \
  --tag-ms 1000 \
  --heartbeat-ms 10000 \
  --auth-stagger-ms 0 \
  --join-stagger-ms 0 \
  --max-p95-ms 1000
```

`--clients`, `--hunters`, and `--runners` resize game-night and stress. Hunters plus runners must equal clients, with at least one of each. Game night's script needs at least 7 runners. `--duration-ms` changes the game length for game-night and stress. `--join-stagger-ms 0` is a simultaneous join. A positive value joins one after another. The race profile forces a simultaneous join even if that flag is set.

Against a real project, only after the adapter exists:

```bash
MANHUNT_ALLOW_REMOTE=1 \
  node --import ./scripts/load-test/register.mjs scripts/load-test/run.ts \
  --adapter ./path/to/factory.ts \
  --profile game-night \
  --duration-ms 8000 \
  --max-p95-ms 2000
```

The process refuses to load a non-memory adapter unless `MANHUNT_ALLOW_REMOTE=1`. It also refuses `MANHUNT_ENV=production` and a `SUPABASE_URL` that looks like production. Do not point this at the live project. Run `auth` only when you intend to spend the anonymous bucket. Do not run `all` or `stress-50` as 50 anonymous sign-ins from one IP.

An in-memory `all` run completes in a few seconds. The current suite is 23 scenarios and 231 assertions. The auth profile records 7 expected rate-limit and injected failures; those scenarios pass because every failure is attributed and inside its budget. Unexpected errors on that run were 0.

## Report

Each scenario records:

- PASS or FAIL, plus every assertion
- Per-operation attempts, successes, expected rejections, unexpected errors, and the unexpected error rate
- Latency min, mean, p50, p95, p99, max
- Authentication failures with client id, code, message, and retry-after when the limiter provides one

Expected rejections (a tag that is out of range, a duplicate tag, a stale fix, a deliberate 429) count in the table and do not fail the scenario. Unexpected errors, a blown latency budget, or an auth-failure count above that scenario's budget do. The default latency budget is 1000 ms p95. That is a sanity check for the in-memory backend. Set `--max-p95-ms` from a dress rehearsal before treating it as a live SLO.

The report also embeds the Supabase limit briefing, including on a passing run.

## Adapter contract

Implement this and export it as the module default:

```typescript
import type { AdapterFactory } from "./tests/multiplayer/adapter";

const factory: AdapterFactory = {
  async create(context) {
    return new YourBackend(context);
  },
};

export default factory;
```

`create` is called once per scenario and must not reuse room state from the previous call. Users on a remote project accumulate. The harness will not clean them up.

`context.clock` is the virtual clock. The in-memory backend uses it, so a 30 minute game finishes immediately. A Supabase adapter's server time is wall clock, so set `clockControl` to `"wall"`. The harness then waits real milliseconds in `passTime`. Pass `--duration-ms 8000` on the first remote game-night run. A wall-clock adapter left on the 30 minute default will sit through the pause proof and the timer expiry.

Call every operation with that player's access token. Do not use the service role inside the adapter. The phone will talk to the API as the player. If row security is missing, a direct client can read locations the adapter would have filtered, and these tests will not see that.

### Session

`authenticate` input:

| Field | Required behavior |
| --- | --- |
| `clientId`, `displayName` | One simulated player. Each call without `refreshToken` creates a distinct user. |
| `networkAddress` | Public IP. Rate limits are per address. The default shared NAT is `203.0.113.10` (documentation range). |
| `mode: "anonymous"` | Create an anonymous user. This is the call that spends the 30/hour bucket. |
| `mode: "preprovisioned"` | Sign in an existing test user. Do not call anonymous sign-in. Stress-50 uses this mode. |
| `refreshToken` | Resume that user, rotate the access token, and do not create a user. A bad refresh token is `unauthenticated`. |

Map HTTP 429 to `ManhuntError` code `rate_limited` and set `retryAfterMs` when you know it. The auth report lists every failure. A failure that is swallowed fails `auth-failure-report`.

### Operations

Authorization order: valid session, then membership, then role or host, then hostile probes, then game state. A non-member is `unauthorized`. A member who is not allowed is `forbidden`. An unknown room, code, or tag is `not_found`.

| Method | Who | Success | Rejection the tests require |
| --- | --- | --- | --- |
| `createRoom` | signed-in user, becomes host, not yet a member | lobby, round 1 | rules outside the clamp: `invalid_argument` |
| `joinRoom` | signed-in user with the room code | one membership per user | bad code `not_found`; full room or role cap `conflict`; closed lobby `invalid_state`; same user and same role returns the same membership |
| `listMembers`, `getSnapshot`, `listTags`, `listJailbreaks`, `victory` | member | no GPS on the snapshot or member list | non-member `unauthorized` |
| `assignRole` | host, lobby only | role change inside the cap | runner `forbidden`; live game `invalid_state`; cap `conflict` |
| `startGame` | host, lobby, at least one of each role | live, timer starts | runner `forbidden`; second start `invalid_state`; `claimedWinner` or `claimedEndsAt` `forbidden` |
| `publishLocation` | member, live, connected | stores that user's fix | paused or wrong phase `invalid_state`; explicit disconnect `invalid_state`; stale or poor accuracy `stale_gps`; future timestamp `invalid_argument`; `claimedUserId` of someone else `forbidden` |
| `visibleLocations` | member | see visibility below | non-member `unauthorized` |
| `triggerReveal` | hunter or host, live | freezes current runner fixes | runner `forbidden`; paused `invalid_state`; omit disconnected runners |
| `requestTag` | hunter, live, both connected | pending, or confirmed in authoritative mode | runner acting `forbidden`; paused `invalid_state`; duplicate open tag `conflict`; same idempotency key returns the original tag; missing or stale fix `stale_gps`; too far `out_of_range`; disconnected target `invalid_state` |
| `confirmTag` | the tagged runner | confirmed and jailed, or the same tag if already confirmed | anyone else `forbidden`; not pending `invalid_state`; distance rechecked |
| `disputeTag` | the tagged runner, pending or inside the dispute window | disputed | hunter `forbidden`; window closed `invalid_state` |
| `resolveDispute` | host | upheld rejects and unjails; denied confirms and jails | runner `forbidden`; not disputed `invalid_state` |
| `jailbreak` | a free runner, not themselves | one jailbreak, target free | hunter or self `forbidden`; not jailed `invalid_state`; too far `out_of_range` |
| `pauseForSafety` | any connected member, live | timer and presence freeze | not live `invalid_state` |
| `resume` | host or the player who paused | remaining time restored | anyone else `forbidden` |
| `heartbeat` | member | refreshes presence; clears a timeout drop | explicit disconnect `invalid_state` |
| `disconnect` / `reconnect` | member | same membership id | reconnect does not insert a second row |
| `expireTimer` | member, only at or after `endsAt` | one victory; later calls return it | early, including the host, `invalid_state`; `claimedWinner` `forbidden` |
| `rematch` | host, phase ended | round + 1, lobby, tags and jail cleared, roles kept | live `invalid_state`; runner `forbidden`; parallel calls advance the round once |
| `subscribe` | member | events already filtered | non-member `unauthorized` |

Check-and-set has to be atomic for join caps, tags, confirms, jailbreaks, rematch, and timer expiry. Two parallel tag requests for one runner produce one tag row. The in-memory backend locks per room because an `await` between the read and the write lets both requests pass. Do the same in a transaction or a single server operation.

### Visibility

- A player sees their own latest fix.
- Hunters see free runners at the last reveal only. A fix published after that reveal stays hidden until the next one.
- Jailed runners' latest fixes are visible to members, so a rescue is possible.
- Hunters do not see other hunters' fixes.
- Free runners do not see hunters or other free runners.
- Live location events follow the same rules. A reveal event sent to a runner contains only that runner's sample.
- This is also the realtime budget. Do not put every GPS write on a postgres-changes channel that every phone subscribes to.

### Rules the server owns

The harness sends `CreateRoomInput.rules` so a scenario can shorten the game or the stale window. Persist and enforce them. Reject values outside these ranges with `invalid_argument`:

| Rule | Allowed |
| --- | --- |
| `durationMs` | 1 second to 3 hours |
| `tagRadiusMeters`, `jailbreakRadiusMeters` | 1 to 100 |
| `staleAfterMs` | 0.5 seconds to 5 minutes |
| `maxAccuracyMeters` | 1 to 100 |
| `revealPeriodMs` | 1 second to 10 minutes |
| `disputeWindowMs` | 1 second to 5 minutes |
| `presenceTimeoutMs` | 1 second to 10 minutes |
| `maxMembers` | 2 to 100 |
| `maxClockSkewMs` | 0 to 60 seconds |
| `tagConfirmMode` | `runner` or `authoritative` |

Game night uses runner confirmation, a 15 m tag and jailbreak radius, a 15 s stale window, 30 m max accuracy, a 20 s dispute window, a 20 s presence timeout, and a 30 minute duration. Caps are 5 hunters and 25 runners. Stress uses the same rules with `maxMembers` 50 and pre-provisioned auth. The play-area center is the synthetic point latitude 30, longitude -97, radius 180 m. Hunters walk at 4 m/s and runners at 3 m/s. Routes are seeded. Seed `20261128` replays the same paths.

Default intervals: location 1 s, reveal 5 s, tag attempt 1 s, heartbeat 10 s, auth stagger 0, join stagger 0.

### Victory, pause, presence

- Hunters win when every runner is jailed while the game is live (`all_runners_jailed`).
- Runners win when the timer reaches `endsAt` and any runner is still free (`timer_expired`).
- A disconnected free runner is still free, so hunters do not win because a phone locked.
- While paused, remaining time does not move and presence does not expire. Tags, publishes, reveals, and jailbreaks fail with `invalid_state`.
- On resume, connected members' last-seen times refresh so the pause itself is not a timeout.
- Explicit disconnect lasts until `reconnect`. A missed heartbeat becomes `timeout` and the next heartbeat or publish clears it.

### Error codes

Throw `ManhuntError` from `tests/multiplayer/errors.ts`. A generic `Error` is counted as `unavailable` and fails the scenario.

| Code | Use |
| --- | --- |
| `unauthenticated` | Missing, forged, or mismatched session. Refresh of an unknown token. |
| `unauthorized` | Authenticated, not a member of this room. |
| `forbidden` | Member, wrong role or host, or a hostile probe. |
| `not_found` | Unknown room, code, player, or tag. |
| `conflict` | Full room, role cap, duplicate tag, already joined as the other role. |
| `stale_gps` | Missing, old, or inaccurate fix. |
| `invalid_argument` | Bad coordinate, future timestamp, illegal rule, empty idempotency key. |
| `invalid_state` | Wrong phase, paused, disconnected, early timer, closed dispute window. |
| `out_of_range` | Farther than the tag or jailbreak radius. The server computes the distance. |
| `rate_limited` | Auth bucket empty. Include `retryAfterMs`. |
| `unavailable` | Adapter method not connected, or an unexpected failure. |

Hostile probes are inputs a real client must not be able to satisfy: `claimedUserId` of another user, `claimedWinner`, and `claimedEndsAt`. Reject them with `forbidden`. Do not add columns for them.

## Supabase free tier, same network

Sources: [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), [Anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous), [Realtime limits](https://supabase.com/docs/guides/realtime/limits), [Pricing](https://supabase.com/pricing), [Compute](https://supabase.com/docs/guides/platform/compute-and-disk). Figures below are the free / Nano plan as published on 2026-11-27.

| Limit | Free / Nano | Effect on this game |
| --- | --- | --- |
| Anonymous sign-ins | 30 per hour per IP, burst = the configured limit | 30 players on one Wi-Fi fill the bucket exactly. |
| Sign-in / sign-up, excluding anonymous | 30 per 5 minutes per IP, burst 30 | Password sign-in has the same burst, but it refills much faster. |
| Token endpoint (password, refresh, PKCE) | 150 per 5 minutes per IP, burst 30 | 30 simultaneous refreshes are the whole burst. |
| Built-in email | 2 per hour | Magic links will not seat the room. |
| Monthly active users | 50,000 included | Irrelevant for one night. |
| Realtime connections | 200 | 30 or 50 phones are inside this if each phone holds one connection. |
| Realtime messages | 100 per second, 2 million per month | A reveal every 30 seconds is fine. Fan-out of every GPS write is not: 30 writers times 30 listeners is 900 events/s at one write per second. |
| Channel joins | 100 per second | A simultaneous join of 30 or 50 is inside this. A reconnect storm in a tight loop is not. |
| Presence | 20 messages/s, and 5 calls per client per 30 seconds | Heartbeat at 10 seconds is 3 calls per 30 seconds. A presence ping on every GPS fix will be disconnected. |
| Database connections | 60 direct, 200 pooler clients, pool size 15 | Phones use the Data API. They must not each open Postgres. Bursts queue in a pool of 15, so join latency can spike without a correctness failure. |
| Database size / egress | 500 MB, 5 GB egress | One night of points is small. A harness loop that creates anonymous users and never deletes them will accumulate. |
| Projects | 2 active, pause after 7 days idle | Wake the project before the game. |

The `auth` profile models the anonymous bucket and the token burst, including refill, per-IP isolation, and refresh that does not spend another anonymous signup. It passes against the in-memory limiter. Against the real project it will create users and then 429, which is the point of that profile.

Supabase recommends captcha on anonymous sign-in because anonymous users are stored. Captcha will block a plain `signInAnonymously` from the harness and from a one-tap join. For this private game, raise the rate limit and leave captcha off, or pre-provision accounts.

Do not send `Sb-Forwarded-For` from the phone to split one Wi-Fi across many buckets.

## Integration checklist

- [ ] `AdapterFactory.create` returns a `ManhuntBackend`.
- [ ] `clockControl` is `"wall"` for Supabase.
- [ ] Every method is mapped. `unimplemented` throws `unavailable` with the method name until then.
- [ ] Errors use the codes above.
- [ ] Calls run as the player's access token.
- [ ] Row security matches the visibility rules. The phone will not go through this process.
- [ ] Tag, join cap, jailbreak, rematch, and expire are atomic.
- [ ] Idempotency keys collapse retries.
- [ ] `authenticate` honors `anonymous`, `preprovisioned`, and `refreshToken`.
- [ ] `rate_limit_anonymous_users` is raised, or the game uses pre-provisioned users.
- [ ] Live GPS is not broadcast to every client.
- [ ] Heartbeats are 10 seconds or slower when they use presence.
- [ ] `node --import ./scripts/load-test/register.mjs scripts/load-test/run.ts --profile all` is PASS on memory.
- [ ] The same command with `--adapter` is run only against a disposable project, with `--duration-ms 8000`.
- [ ] `MANHUNT_ENV` is not `production`, and `SUPABASE_URL` is not the live project.

## Failure guide

| Result | Likely cause |
| --- | --- |
| `rate_limited` on authenticate, 30 successes | Anonymous or token burst. Raise the limit, stagger auth, or refresh instead of creating users. |
| `unauthorized` on a member's read | Token is not the member's, or room id was treated as a secret. |
| Hunter sees a runner move between reveals | Live GPS is leaking. Visibility and the realtime channel are both wrong. |
| Two tag rows, or two jailbreaks | The check and the write are not atomic. |
| Timer ends during a pause | Pause is not freezing `endsAt`. |
| Hunter victory while a phone is disconnected and free | Disconnected runners must still count as free. |
| `unavailable` naming a method | That operation is not connected yet. |
| Latency budget | In memory, this is a harness bug if p95 is over 1000 ms. Remotely, raise `--max-p95-ms` from the dress rehearsal or shorten the write path. |
