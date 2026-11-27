import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createJsonFileKeyValueStore,
  createMemoryStore,
  createSecureStoreAdapter,
  type SecureStoreLike,
} from "../../src/services/location/adapters";
import { STORAGE_KEYS } from "../../src/services/location/constants";
import { LocationError } from "../../src/services/location/errors";
import { TrackingRepository } from "../../src/services/location/persistence";
import { session } from "./helpers.ts";

test("secure store writes are readable after the first unlock", async () => {
  const values = new Map<string, string>();
  const options: Array<{ keychainAccessible?: string } | undefined> = [];
  const secure: SecureStoreLike = {
    AFTER_FIRST_UNLOCK: "AFTER_FIRST_UNLOCK",
    async getItemAsync(key) {
      return values.get(key) ?? null;
    },
    async setItemAsync(key, value, option) {
      options.push(option);
      values.set(key, value);
    },
    async deleteItemAsync(key) {
      values.delete(key);
    },
  };
  const store = createSecureStoreAdapter(secure);
  await store.setItem("hunt.location.session.v1", "token");
  assert.equal(options[0]?.keychainAccessible, "AFTER_FIRST_UNLOCK");
  assert.equal(await store.getItem("hunt.location.session.v1"), "token");
});

test("secure store without after-first-unlock is refused", () => {
  assert.throws(
    () =>
      createSecureStoreAdapter({
        async getItemAsync() {
          return null;
        },
        async setItemAsync() {
          return undefined;
        },
        async deleteItemAsync() {
          return undefined;
        },
      }),
    (error: unknown) => error instanceof LocationError && error.code === "secure-store-not-configured",
  );
});

test("oversized secure values are refused before they reach the keychain", async () => {
  let writes = 0;
  const secure: SecureStoreLike = {
    AFTER_FIRST_UNLOCK: "AFTER_FIRST_UNLOCK",
    async getItemAsync() {
      return null;
    },
    async setItemAsync() {
      writes += 1;
    },
    async deleteItemAsync() {
      return undefined;
    },
  };
  const store = createSecureStoreAdapter(secure, { maxBytes: 8 });
  await assert.rejects(store.setItem("k", "123456789"), (error: unknown) => {
    return error instanceof LocationError && error.code === "value-too-large";
  });
  assert.equal(writes, 0);
});

test("a session that does not fit keeps only the refresh token", async () => {
  const repo = new TrackingRepository(createMemoryStore(), createMemoryStore());
  const saved = await repo.saveSession(
    session({ accessToken: "a".repeat(400), refreshToken: "refresh-token" }),
    180,
  );
  assert.equal(saved.accessToken, "");
  const loaded = await repo.loadSession();
  assert.equal(loaded?.accessToken, "");
  assert.equal(loaded?.refreshToken, "refresh-token");
  assert.equal(loaded?.userId, "user-1");
});

test("clearing a lease keeps the session", async () => {
  const repo = new TrackingRepository(createMemoryStore(), createMemoryStore());
  await repo.saveSession(session(), 2048);
  await repo.saveLease(
    {
      leaseId: "lease-1",
      gameId: "game-1",
      playerId: "player-1",
      issuedAtMs: 10,
      expiresAtMs: 20,
    },
    2048,
  );
  await repo.clearLease();
  assert.equal((await repo.loadLease()), null);
  assert.equal((await repo.loadSession())?.accessToken, "access-token");
});

test("the queue drops oldest fixes until it fits", async () => {
  const writes: string[] = [];
  const state = {
    async getItem() {
      return null;
    },
    async setItem(_key: string, value: string) {
      writes.push(value);
      if (value.length > 80) {
        throw new LocationError("value-too-large", "too big");
      }
    },
    async deleteItem() {
      return undefined;
    },
  };
  const repo = new TrackingRepository(createMemoryStore(), state);
  const sample = {
    latitude: 1,
    longitude: 2,
    accuracyMeters: 5,
    altitudeMeters: null,
    altitudeAccuracyMeters: null,
    speedMps: null,
    headingDegrees: null,
    recordedAtMs: 10,
    mocked: false,
    source: "gps" as const,
  };
  const saved = await repo.saveQueue(
    [1, 2, 3, 4].map((id) => ({
      submissionId: `sub-${id}`,
      sample,
      heartbeat: false,
      enqueuedAtMs: id,
    })),
    10,
  );
  assert.equal(saved.length < 4, true);
  assert.equal(writes.length > 1, true);
});

test("json file state round-trips keys", async () => {
  let raw: string | null = null;
  const store = createJsonFileKeyValueStore({
    async read() {
      return raw;
    },
    async write(contents) {
      raw = contents;
    },
  });
  await store.setItem(STORAGE_KEYS.queue, "[]");
  assert.equal(await store.getItem(STORAGE_KEYS.queue), "[]");
  await store.deleteItem(STORAGE_KEYS.queue);
  assert.equal(await store.getItem(STORAGE_KEYS.queue), null);
});
