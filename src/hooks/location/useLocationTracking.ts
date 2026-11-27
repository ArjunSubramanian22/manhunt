import { useCallback, useEffect, useState } from "react";
import type { LocationTrackingService } from "../../services/location/service";
import type { StartTrackingInput, TrackingStatus, TrackingStopReason } from "../../services/location/types";

export interface LocationTrackingController {
  status: TrackingStatus | null;
  error: Error | null;
  start: (input: StartTrackingInput) => Promise<void>;
  stop: (reason: Extract<TrackingStopReason, "left-game" | "game-ended" | "user-stopped" | "sign-out">) => Promise<void>;
}

export function useLocationTracking(service: LocationTrackingService): LocationTrackingController {
  const [status, setStatus] = useState<TrackingStatus | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = service.subscribe((next) => {
      if (active) {
        setStatus(next);
      }
    });
    service.getStatus().then(
      (next) => {
        if (active) {
          setStatus(next);
        }
      },
      (caught: unknown) => {
        if (active) {
          setError(caught instanceof Error ? caught : new Error("Location status failed."));
        }
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [service]);

  const start = useCallback(
    async (input: StartTrackingInput) => {
      setError(null);
      try {
        await service.start(input);
      } catch (caught) {
        const next = caught instanceof Error ? caught : new Error("Location tracking could not start.");
        setError(next);
        throw next;
      }
    },
    [service],
  );

  const stop = useCallback(
    async (reason: Extract<TrackingStopReason, "left-game" | "game-ended" | "user-stopped" | "sign-out">) => {
      setError(null);
      try {
        await service.stop(reason);
      } catch (caught) {
        const next = caught instanceof Error ? caught : new Error("Location tracking could not stop.");
        setError(next);
        throw next;
      }
    },
    [service],
  );

  return { status, error, start, stop };
}
