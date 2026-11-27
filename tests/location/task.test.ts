import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryStore } from "../../src/services/location/adapters";
import { createHuntLocation } from "../../src/services/location/createHuntLocation";
import { BACKGROUND_LOCATION_TASK } from "../../src/services/location/constants";
import type { ExpoLocationFixLike, ExpoTaskManagerLike } from "../../src/services/location/adapters";
import { bindHuntLocationService } from "../../src/services/location/task";
import { endpoint, fix, lease, session } from "./helpers.ts";

test("the background task is installed once and submits fixes for the bound service", async () => {
  const executors: Array<
    (body: { data?: { locations?: ExpoLocationFixLike[] }; error?: { message?: string } | null }) => Promise<void>
  > = [];
  let defined = false;
  const taskManager: ExpoTaskManagerLike = {
    isTaskDefined() {
      return defined;
    },
    defineTask(_name, executor) {
      defined = true;
      executors.push(executor);
    },
  };
  const requests: string[] = [];
  const hunt = createHuntLocation({
    platform: "ios",
    taskManager,
    secretStore: createMemoryStore(),
    stateStore: createMemoryStore(),
    now: () => 1_700_000_000_000,
    sleep: async () => undefined,
    random: () => 0.5,
    location: {
      async hasServicesEnabledAsync() {
        return true;
      },
      async getForegroundPermissionsAsync() {
        return { status: "granted", granted: true, canAskAgain: true, ios: { scope: "always", accuracy: "full" } };
      },
      async requestForegroundPermissionsAsync() {
        return { status: "granted", granted: true, canAskAgain: true };
      },
      async getBackgroundPermissionsAsync() {
        return { status: "granted", granted: true, canAskAgain: true, ios: { scope: "always", accuracy: "full" } };
      },
      async requestBackgroundPermissionsAsync() {
        return { status: "granted", granted: true, canAskAgain: true };
      },
      async startLocationUpdatesAsync() {
        return undefined;
      },
      async stopLocationUpdatesAsync() {
        return undefined;
      },
      async hasStartedLocationUpdatesAsync() {
        return false;
      },
      async watchPositionAsync() {
        return { remove() {} };
      },
    },
    transport: {
      async submit(request) {
        requests.push(request.body.submissionId);
        return { ok: true, status: 200, retryable: false };
      },
    },
  });
  assert.equal(hunt.taskName, BACKGROUND_LOCATION_TASK);
  hunt.installBackgroundTask();
  hunt.installBackgroundTask();
  assert.equal(executors.length, 1);
  bindHuntLocationService(hunt.service);
  await hunt.service.start({
    session: session(),
    lease: lease(1_700_000_000_000),
    endpoint: endpoint(),
  });
  const point = fix({ timestamp: 1_700_000_000_000 });
  await executors[0]?.({
    data: {
      locations: [
        {
          coords: point.coords,
          timestamp: point.timestamp,
          mocked: false,
        },
      ],
    },
  });
  assert.equal(requests.length, 1);
});
