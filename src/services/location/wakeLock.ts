import type { WakeLockController, WakeLockState } from "./types";

export interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener?(type: "release", listener: () => void): void;
}

export interface WakeLockNavigatorLike {
  wakeLock?: {
    request(type: "screen"): Promise<WakeLockSentinelLike>;
  };
}

export interface VisibilityDocumentLike {
  visibilityState?: string;
  addEventListener?(type: "visibilitychange", listener: () => void): void;
  removeEventListener?(type: "visibilitychange", listener: () => void): void;
}

/**
 * Screen Wake Lock keeps a browser tab awake during a game. The browser
 * releases it when the tab is hidden; we request it again when the tab
 * becomes visible. There is no locked-screen background geolocation on the web.
 */
export function createScreenWakeLock(
  navigatorLike: WakeLockNavigatorLike | undefined,
  documentLike: VisibilityDocumentLike | undefined,
): WakeLockController {
  let desired = false;
  let state: WakeLockState = navigatorLike?.wakeLock ? "released" : "unsupported";
  let sentinel: WakeLockSentinelLike | null = null;

  const onRelease = (): void => {
    sentinel = null;
    if (!desired) {
      state = "released";
      return;
    }
    if (documentLike?.visibilityState === "hidden") {
      state = "released";
      return;
    }
    void requestLock();
  };

  const onVisibility = (): void => {
    if (!desired || documentLike?.visibilityState === "hidden") {
      return;
    }
    if (!sentinel) {
      void requestLock();
    }
  };

  documentLike?.addEventListener?.("visibilitychange", onVisibility);

  async function requestLock(): Promise<WakeLockState> {
    if (!navigatorLike?.wakeLock) {
      state = "unsupported";
      return state;
    }
    state = "pending";
    try {
      const next = await navigatorLike.wakeLock.request("screen");
      if (!desired) {
        await next.release().catch(() => undefined);
        state = "released";
        return state;
      }
      sentinel = next;
      next.addEventListener?.("release", onRelease);
      state = "active";
      return state;
    } catch {
      sentinel = null;
      state = "released";
      return state;
    }
  }

  return {
    get state() {
      return state;
    },
    async acquire() {
      desired = true;
      if (documentLike?.visibilityState === "hidden") {
        state = "released";
        return state;
      }
      return requestLock();
    },
    async release() {
      desired = false;
      const current = sentinel;
      sentinel = null;
      if (current) {
        await current.release().catch(() => undefined);
      }
      state = navigatorLike?.wakeLock ? "released" : "unsupported";
    },
  };
}
