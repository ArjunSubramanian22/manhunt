import assert from "node:assert/strict";
import { test } from "node:test";
import { createScreenWakeLock, type WakeLockSentinelLike } from "../../src/services/location/wakeLock";

test("screen wake lock is acquired and released", async () => {
  let released = false;
  const navigatorLike = {
    wakeLock: {
      async request(type: "screen"): Promise<WakeLockSentinelLike> {
        assert.equal(type, "screen");
        return {
          async release() {
            released = true;
          },
        };
      },
    },
  };
  const lock = createScreenWakeLock(navigatorLike, { visibilityState: "visible" });
  assert.equal(await lock.acquire(), "active");
  assert.equal(lock.state, "active");
  await lock.release();
  assert.equal(released, true);
  assert.equal(lock.state, "released");
});

test("wake lock is requested again when the tab becomes visible", async () => {
  let requests = 0;
  let onRelease: (() => void) | undefined;
  const listeners: Array<() => void> = [];
  let visibility = "visible";
  const navigatorLike = {
    wakeLock: {
      async request(): Promise<WakeLockSentinelLike> {
        requests += 1;
        return {
          async release() {
            return undefined;
          },
          addEventListener(_type: "release", listener: () => void) {
            onRelease = listener;
          },
        };
      },
    },
  };
  const lock = createScreenWakeLock(navigatorLike, {
    get visibilityState() {
      return visibility;
    },
    addEventListener(_type: "visibilitychange", listener: () => void) {
      listeners.push(listener);
    },
  });
  await lock.acquire();
  assert.equal(requests, 1);
  visibility = "hidden";
  onRelease?.();
  assert.equal(requests, 1);
  visibility = "visible";
  listeners[0]?.();
  await Promise.resolve();
  assert.equal(requests, 2);
});

test("missing wake lock support does not fail tracking setup", async () => {
  const lock = createScreenWakeLock({}, { visibilityState: "visible" });
  assert.equal(await lock.acquire(), "unsupported");
  await lock.release();
  assert.equal(lock.state, "unsupported");
});
