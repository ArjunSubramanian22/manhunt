import { BACKGROUND_LOCATION_TASK } from "./constants";
import type { ExpoTaskManagerLike } from "./adapters";
import type { RawLocationFix } from "./types";

export interface BackgroundTaskHost {
  ingestFixes(fixes: RawLocationFix[], origin: "task"): Promise<void>;
  noteTaskError(message: string): Promise<void>;
}

const holder: { service: BackgroundTaskHost | null } = { service: null };

export function bindHuntLocationService(service: BackgroundTaskHost | null): void {
  holder.service = service;
}

export function getHuntLocationService(): BackgroundTaskHost | null {
  return holder.service;
}

/**
 * Call this at module scope, before React renders. A locked-screen location
 * event can relaunch the JS bundle without mounting any component.
 */
export function installBackgroundLocationTask(taskManager: ExpoTaskManagerLike): void {
  if (taskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
    return;
  }
  taskManager.defineTask(BACKGROUND_LOCATION_TASK, async (body) => {
    const service = holder.service;
    if (!service) {
      return;
    }
    try {
      if (body.error) {
        await service.noteTaskError(body.error.message ?? "Background location task error");
        return;
      }
      await service.ingestFixes(body.data?.locations ?? [], "task");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Background location task failed";
      try {
        await service.noteTaskError(message);
      } catch {
        // The native task runner should not observe a rejection.
      }
    }
  });
}
