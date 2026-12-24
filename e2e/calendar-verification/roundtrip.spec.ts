import { dragSchedule } from "./grid.ts";
import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { trialFixture } from "../../apps/server/test/calendar-verification/trial-fixture.ts";
import { roundTrip } from "./roundtrip.ts";
import { verifyAgenda } from "./agenda.ts";

test.use({ trace: "off", screenshot: "off", video: "off" });

test("rehearses the private two-way check without a live Google account", async ({
  playwright,
  browserName,
}, info) => {
  await mkdir(info.outputDir, { recursive: true });
  const { fake, options } = await trialFixture(info.outputDir);

  const report = await roundTrip({
    ...options,
    grid: (input) => dragSchedule(input, playwright[browserName]),
    agenda: (input, signal) =>
      verifyAgenda(input, signal, playwright[browserName], info.project.use.viewport),
  });

  expect(report).toEqual({
    status: "passed",
    stage: "finished",
    checks: [
      "preflight",
      "create",
      "outbound",
      "resize",
      "move",
      "undo",
      "inbound",
      "delete",
      "agenda",
    ],
    lockRetained: false,
  });
  expect(fake.committed).toHaveLength(7);
  expect(new Set(fake.committed).size).toBe(1);
  expect(
    fake
      .snapshot(options.pin.remoteId)
      .filter((item) => item.status !== "cancelled")
      .map((item) => item.id),
  ).toEqual(["fixture"]);
});

for (const series of ["timed", "all-day"] as const)
  test(
    "shows the " + series + " provider winner in Agenda after a stale save",
    async ({ playwright, browserName }, info) => {
      await mkdir(info.outputDir, { recursive: true });
      const { options } = await trialFixture(info.outputDir);
      let seen = false;

      const report = await roundTrip({
        ...options,
        series,
        agenda: (input, signal) => {
          if (input.occurrence.uid !== options.pin.occurrence.uid) {
            expect(input.occurrence).toMatchObject(
              series === "timed"
                ? { startInstant: "2025-03-09T16:00:00Z" }
                : { startDate: "2025-03-09" },
            );
            seen = true;
          }

          return verifyAgenda(input, signal, playwright[browserName], info.project.use.viewport);
        },
      });

      expect(report).toMatchObject({ status: "passed", lockRetained: false });
      expect(seen).toBe(true);
    },
  );
