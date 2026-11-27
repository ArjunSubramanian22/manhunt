import type { BackendFactory } from "../adapter";
import { gameNightConfig } from "../config";
import { generateRoute, haversineMeters, pointFromOffset } from "../gps";
import { withScenario } from "../scenario-kit";
import type { ScenarioResult } from "../report";

export function runGpsScenario(factory: BackendFactory): Promise<ScenarioResult> {
  return withScenario(
    "gps-routes",
    gameNightConfig(),
    factory,
    async (io) => {
      const area = io.config.area;
      const options = {
        seed: io.config.seed,
        durationMs: 10_000,
        tickMs: 1_000,
        speedMps: 3,
        area,
      };
      const first = generateRoute(options);
      const second = generateRoute(options);
      io.assertions.check(
        "route-is-deterministic",
        JSON.stringify(first) === JSON.stringify(second),
        `${first.length} samples`,
      );
      const other = generateRoute({ ...options, seed: options.seed + 1 });
      io.assertions.check(
        "route-changes-with-seed",
        JSON.stringify(first) !== JSON.stringify(other),
        "distinct seeds",
      );
      io.assertions.check("route-has-a-sample-per-tick", first.length === 10, `${first.length}`);

      let withinSpeed = true;
      let insideArea = true;
      for (let index = 0; index < first.length; index += 1) {
        const sample = first[index];
        if (!sample) continue;
        if (haversineMeters(area.center, sample.point) > area.radiusMeters + 2) insideArea = false;
        const previous = first[index - 1];
        if (!previous) continue;
        if (haversineMeters(previous.point, sample.point) > 3 + 0.05) withinSpeed = false;
      }
      io.assertions.check("route-stays-in-the-play-area", insideArea, `radius ${area.radiusMeters} m`);
      io.assertions.check("route-respects-speed", withinSpeed, "3 m/s");

      const north = haversineMeters(area.center, pointFromOffset(area.center, 0, 1_000));
      const close = haversineMeters(area.center, pointFromOffset(area.center, 8, 0));
      const far = haversineMeters(area.center, pointFromOffset(area.center, 100, 0));
      io.assertions.check("offset-matches-haversine", Math.abs(north - 1_000) / 1_000 < 0.015, `${north.toFixed(1)} m`);
      io.assertions.check("eight-meters-is-inside-tag-radius", close < 15 && close > 5, `${close.toFixed(2)} m`);
      io.assertions.check("one-hundred-meters-is-outside-tag-radius", far > 15, `${far.toFixed(2)} m`);
    },
    ["Routes are synthetic and seeded. The same seed replays the same walk."],
  );
}
