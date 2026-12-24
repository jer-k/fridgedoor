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
