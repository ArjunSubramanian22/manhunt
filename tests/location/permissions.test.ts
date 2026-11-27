import assert from "node:assert/strict";
import { test } from "node:test";
import { acquireLocationPermissions, evaluatePermissions } from "../../src/services/location/permissions";
import type { NativeLocationClient, NativePermissionResponse } from "../../src/services/location/types";
import { granted } from "./helpers.ts";

test("background permission is requested only after foreground permission is granted", async () => {
  const calls: string[] = [];
  let foreground: NativePermissionResponse = { status: "undetermined", granted: false, canAskAgain: true };
  const client: NativeLocationClient = {
    async hasServicesEnabled() {
      return true;
    },
    async getForegroundPermission() {
      calls.push("get-foreground");
      return foreground;
    },
    async requestForegroundPermission() {
      calls.push("request-foreground");
      foreground = granted();
      return foreground;
    },
    async getBackgroundPermission() {
      calls.push("get-background");
      return { status: "undetermined", granted: false, canAskAgain: true };
    },
    async requestBackgroundPermission() {
      calls.push("request-background");
      return granted({ ios: { scope: "always", accuracy: "full" } });
    },
    async startUpdates() {
      return undefined;
    },
    async stopUpdates() {
      return undefined;
    },
    async hasStartedUpdates() {
      return false;
    },
    async watchPosition() {
      return { remove() {} };
    },
  };
  const snapshot = await acquireLocationPermissions(client, "ios", {
    requireBackground: true,
    requirePrecise: true,
  });
  assert.deepEqual(calls, ["get-foreground", "request-foreground", "get-background", "request-background"]);
  assert.equal(snapshot.canTrackInBackground, true);
  assert.equal(snapshot.gameplayReady, true);
});

test("a denied foreground prompt does not continue into the background prompt", async () => {
  const calls: string[] = [];
  const client: NativeLocationClient = {
    async hasServicesEnabled() {
      return true;
    },
    async getForegroundPermission() {
      calls.push("get-foreground");
      return { status: "undetermined", granted: false, canAskAgain: true };
    },
    async requestForegroundPermission() {
      calls.push("request-foreground");
      return { status: "denied", granted: false, canAskAgain: false };
    },
    async getBackgroundPermission() {
      calls.push("get-background");
      return { status: "undetermined", granted: false, canAskAgain: true };
    },
    async requestBackgroundPermission() {
      calls.push("request-background");
      return granted();
    },
    async startUpdates() {
      return undefined;
    },
    async stopUpdates() {
      return undefined;
    },
    async hasStartedUpdates() {
      return false;
    },
    async watchPosition() {
      return { remove() {} };
    },
  };
  const snapshot = await acquireLocationPermissions(client, "android", {
    requireBackground: true,
    requirePrecise: true,
  });
  assert.equal(calls.includes("request-background"), false);
  assert.equal(snapshot.blockedReason, "foreground-denied");
  assert.equal(snapshot.canTrackInBackground, false);
});

test("reduced accuracy is not ready for gameplay", () => {
  const snapshot = evaluatePermissions({
    platform: "ios",
    servicesEnabled: true,
    foreground: granted({ ios: { scope: "always", accuracy: "reduced" } }),
    background: granted({ ios: { scope: "always", accuracy: "reduced" } }),
    requirePrecise: true,
    requireBackground: true,
  });
  assert.equal(snapshot.precise, false);
  assert.equal(snapshot.blockedReason, "reduced-accuracy");
  assert.equal(snapshot.gameplayReady, false);
});

test("disabled location services do not prompt", async () => {
  const calls: string[] = [];
  const client: NativeLocationClient = {
    async hasServicesEnabled() {
      return false;
    },
    async getForegroundPermission() {
      calls.push("get-foreground");
      return { status: "undetermined", granted: false, canAskAgain: true };
    },
    async requestForegroundPermission() {
      calls.push("request-foreground");
      return granted();
    },
    async getBackgroundPermission() {
      calls.push("get-background");
      return { status: "undetermined", granted: false, canAskAgain: true };
    },
    async requestBackgroundPermission() {
      calls.push("request-background");
      return granted();
    },
    async startUpdates() {
      return undefined;
    },
    async stopUpdates() {
      return undefined;
    },
    async hasStartedUpdates() {
      return false;
    },
    async watchPosition() {
      return { remove() {} };
    },
  };
  const snapshot = await acquireLocationPermissions(client, "android", {
    requireBackground: true,
    requirePrecise: true,
  });
  assert.deepEqual(calls, ["get-foreground", "get-background"]);
  assert.equal(snapshot.blockedReason, "services-disabled");
});
