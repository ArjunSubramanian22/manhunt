import { useCallback, useEffect, useState } from "react";
import type { LocationTrackingService } from "../../services/location/service";
import type { PermissionSnapshot, TrackingMode } from "../../services/location/types";

export interface LocationPermissionController {
  snapshot: PermissionSnapshot | null;
  error: Error | null;
  loading: boolean;
  refresh: () => Promise<void>;
  request: (mode?: TrackingMode) => Promise<void>;
}

export function useLocationPermissions(service: LocationTrackingService): LocationPermissionController {
  const [snapshot, setSnapshot] = useState<PermissionSnapshot | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSnapshot(await service.checkPermissions());
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error("Location permissions could not be read."));
    } finally {
      setLoading(false);
    }
  }, [service]);

  const request = useCallback(
    async (mode?: TrackingMode) => {
      setLoading(true);
      setError(null);
      try {
        setSnapshot(await service.requestPermissions(mode));
      } catch (caught) {
        const next = caught instanceof Error ? caught : new Error("Location permission request failed.");
        setError(next);
        throw next;
      } finally {
        setLoading(false);
      }
    },
    [service],
  );

  useEffect(() => {
    // Permission state has to be read from the platform after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refresh writes that snapshot
    void refresh();
  }, [refresh]);

  return { snapshot, error, loading, refresh, request };
}
