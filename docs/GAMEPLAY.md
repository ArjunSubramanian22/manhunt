# Infection

HUNT is a real-world pursuit game. New matches are infection only.

A hunter tags a runner by hand and sends a tag request. The server checks that both players are in the match, that the hunter is a hunter, that the runner is still a runner, that the match is active, and that both GPS fixes are fresh and close enough. The runner confirms or disputes the touch. GPS never applies a tag by itself.

A confirmed tag turns that runner into a hunter in the same database transaction. The next state sent to that player is built with the hunter role, so runner locations appear immediately and hunter coordinates stay hidden from anyone who is still a runner. The match continues. Every client sees the new hunter and runner counts.

Hunters win when zero runners remain. Runners win when the timer expires with at least one runner still human.

## Who sees a location

During the head start, hunters do not receive runner coordinates. They can see fellow hunters.

After the head start, and while the match is paused, a hunter receives the current GPS point of every active runner and every fellow hunter. A runner receives fellow runners only. A runner payload does not include hunter latitude, longitude, markers, trails, or recon circles.

Safe is over 80 meters. Nearby is within 80. Danger is within 50. Critical is within 25. The warning has no direction.

A fix older than 15 seconds, or less accurate than 50 meters, is marked stale. A player whose presence is older than 20 seconds is marked offline. Points older than two minutes are omitted. When the match finishes or a player leaves, opponent coordinates stop.

Phones upload a fix about every 4 seconds. The game screen asks the server again about every 3 to 4.5 seconds while the hunt is running.

Players agree to this tracking on the create screen and the join screen before they enter.

## Power-ups

Decoy, ghost, and recon are not part of infection. Recon would show hunter areas to runners. Decoy and ghost would hide or fake a runner who should stay visible. New infection rows keep power-ups off. The buttons are not on the create screen or the play screen.

Older classic rows can still use the existing power-up functions. Those functions, the jail tables, and the jailbreak functions are still in the database. New games cannot select them.

## Apply the database migration

Run this once in the Supabase SQL editor, after `0007_tag_expiry_message.sql` is already applied. Do not run `0001` through `0007` again.

1. Open the Supabase project used by the app.
2. Open SQL Editor, then New query.
3. Paste the full contents of `supabase/migrations/0008_infection_live.sql`.
4. Run it.
5. Confirm the result says success. The script creates `private.enforce_infection_game`, replaces `private.build_state`, and wraps `activate_powerup` and `collect_powerup`.
6. Do not run the file a second time. The `alter function ... rename` lines fail if the functions were already renamed.

Until that file has been run, the live project still uses the previous location payload. Hunters will not receive the new `tracks` list.

## Apply 0009_reliability.sql

Run this once after `0008_infection_live.sql`. Do not run it twice, and do not rerun older files.

1. Open the SQL editor.
2. Paste `supabase/migrations/0009_reliability.sql`.
3. Run it.

It rejects stale and out-of-order GPS, stops tracking when a match is over, requires a fresh fix before an infection match starts, turns a weak-GPS tag into a host review, and adds `join_status` so the join screen can poll without creating another request.

## Apply 0010_location_lock_order.sql

Run this once after `0009_reliability.sql`. A 30-player run on the live database deadlocked when a location upload locked a player row before the game row while `get_game_state` locked the game row first. This migration makes location uploads take a shared lock on the game row before they write the player. Do not rerun it.

`npm run migrations:prepare` rebuilds `supabase/deploy.sql` for an empty database only. It does not change the live project.
