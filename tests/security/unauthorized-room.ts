import type { BackendFactory } from "../multiplayer/adapter";
import { expectError } from "../multiplayer/scenario-kit";
import type { ScenarioResult } from "../multiplayer/report";
import { openRoom, runSecurityScenario } from "./fixture";

export function runUnauthorizedRoom(factory: BackendFactory): Promise<ScenarioResult> {
  return runSecurityScenario(
    "unauthorized-room",
    factory,
    async (io) => {
      const { room, host, runners, outsider } = await openRoom(io, 1, 1, { start: false });
      const runner = runners[0];
      if (!runner) return;
      await expectError(io, "outsider-cannot-list-members", "unauthorized", () =>
        io.backend.listMembers(outsider, room.id, ["unauthorized"]),
      );
      await expectError(io, "outsider-cannot-read-snapshot", "unauthorized", () =>
        io.backend.getSnapshot(outsider, room.id, ["unauthorized"]),
      );
      await expectError(io, "outsider-cannot-publish", "unauthorized", () =>
        io.backend.publishLocation(
          outsider,
          {
            roomId: room.id,
            point: io.config.area.center,
            recordedAt: io.clock.now(),
            accuracyMeters: 5,
          },
          ["unauthorized"],
        ),
      );
      await expectError(io, "unknown-room-code", "not_found", () =>
        io.backend.joinRoom(outsider, { code: "ZZZZZZ", requestedRole: "runner" }, ["not_found"]),
      );
      await expectError(io, "unknown-room-id", "not_found", () =>
        io.backend.getSnapshot(host, "room-missing", ["not_found"]),
      );

      const forged = { ...host, accessToken: "forged-token" };
      const mismatched = { ...host, userId: "usr_other" };
      await expectError(io, "forged-token-is-rejected", "unauthenticated", () =>
        io.backend.getSnapshot(forged, room.id, ["unauthenticated"]),
      );
      await expectError(io, "token-does-not-trust-a-client-user-id", "unauthenticated", () =>
        io.backend.listMembers(mismatched, room.id, ["unauthenticated"]),
      );

      const otherHost = await io.backend.authenticate({
        clientId: "other-host",
        displayName: "Other host",
        networkAddress: io.config.sharedNetwork,
        mode: io.config.auth.mode,
      });
      const other = await io.backend.createRoom(otherHost, { caps: { hunters: 1, runners: 1 } });
      await io.backend.joinRoom(otherHost, { code: other.code, requestedRole: "hunter" });
      await expectError(io, "member-cannot-read-another-room", "unauthorized", () =>
        io.backend.getSnapshot(host, other.id, ["unauthorized"]),
      );
      await expectError(io, "member-cannot-list-another-rooms-tags", "unauthorized", () =>
        io.backend.listTags(runner, other.id, ["unauthorized"]),
      );
    },
    ["Room ids are not capabilities. The access token is. A member of one room cannot read another."],
  );
}
