import type { BackendFactory } from "../multiplayer/adapter";
import type { ScenarioResult } from "../multiplayer/report";
import { runDuplicateTags } from "./duplicate-tags";
import { runGameStateManipulation } from "./game-state";
import { runRoleEscalation } from "./role-escalation";
import { runStaleGps } from "./stale-gps";
import { runUnauthorizedLocation } from "./unauthorized-location";
import { runUnauthorizedRoom } from "./unauthorized-room";

export async function runSecuritySuite(factory: BackendFactory): Promise<ScenarioResult[]> {
  return [
    await runUnauthorizedLocation(factory),
    await runUnauthorizedRoom(factory),
    await runRoleEscalation(factory),
    await runDuplicateTags(factory),
    await runStaleGps(factory),
    await runGameStateManipulation(factory),
  ];
}
