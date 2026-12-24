import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
import { trialFixture } from "../../apps/server/test/calendar-verification/trial-fixture.ts";
import { makeFakeGoogle } from "../../packages/calendar/test/google/fake-google.ts";
import { roundTrip } from "./roundtrip.ts";

test("holds the lock after a lost create and declines a second run without traffic", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  const { fake, options } = await trialFixture(info.outputDir);
  const trial = { ...options, agenda: async () => ({ verified: true, clean: true }) };
  fake.loseNextWrite();
  expect(await roundTrip(trial)).toMatchObject({
    status: "failed",
    stage: "create",
    lockRetained: true,
  });
  const reads = fake.requests.length;
  const requestId = await readFile(info.outputPath("run.lock", "request-id"), "utf8");
  expect(
    fake
      .snapshot(options.pin.remoteId)
      .some((event) => event.id === "fd" + requestId.replaceAll("-", "")),
  ).toBe(true);
  expect(await roundTrip(trial)).toMatchObject({
    status: "failed",
    stage: "lock",
    lockRetained: true,
  });
  expect(fake.requests).toHaveLength(reads);
  expect(fake.committed).toHaveLength(1);
});

test("stops on a peer edit before the inbound patch without overwriting or deleting it", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  const { fake, options } = await trialFixture(info.outputDir);

  const result = await roundTrip({
    ...options,
    agenda: async () => {
      if (fake.committed.length === 2) fake.raceNextWrite();

      return { verified: true, clean: true };
    },
  });

  expect(result).toMatchObject({ status: "failed", stage: "inbound", lockRetained: true });
  expect(fake.committed).toHaveLength(2);
  expect(fake.snapshot(options.pin.remoteId).map((e) => e.summary)).toContain("Remote PATCH");
});

test("rejects a changed destination, unrelated fixture or reader before any edit", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  const { fake, options } = await trialFixture(info.outputDir);

  for (const change of [
    { remoteId: "wrong" },
    { accountId: "wrong" },
    { calendarId: "wrong" },
    { accountUpdatedAt: "wrong" },
    { linkId: "wrong" },
    { occurrence: { ...options.pin.occurrence, title: "unrelated" } },
    {},
  ]) {
    if (!Object.keys(change).length) fake.setRole("reader");

    const result = await roundTrip({
      ...options,
      pin: { ...options.pin, ...change },
      agenda: async () => ({ verified: true, clean: true }),
    });

    expect(result).toMatchObject({ status: "failed", stage: "preflight", lockRetained: false });
  }

  expect(fake.committed).toHaveLength(0);
  expect(fake.requests.filter((r) => r.path.includes("/events") && r.method !== "GET")).toEqual([]);
});

test("fails a missing Agenda confirmation but still removes the verified disposable appointment", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  const { options, fake } = await trialFixture(info.outputDir);

  const result = await roundTrip({
    ...options,
    agenda: async () => ({ verified: fake.committed.length !== 2, clean: true }),
  });

  expect(result).toMatchObject({ status: "failed", stage: "agenda", lockRetained: false });
  expect(fake.committed).toHaveLength(4);
  expect(
    fake.snapshot(options.pin.remoteId).filter((row) => row.status !== "cancelled"),
  ).toMatchObject([{ id: "fixture" }]);
});

test("does not delete an appointment changed during final review", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  const { options, fake } = await trialFixture(info.outputDir);

  const result = await roundTrip({
    ...options,
    agenda: async () => {
      if (fake.committed.length === 3) fake.raceNextWrite();

      return { verified: true, clean: true };
    },
  });

  expect(result).toMatchObject({ status: "failed", stage: "delete", lockRetained: true });
  expect(fake.committed).toHaveLength(3);
  expect(fake.snapshot(options.pin.remoteId).some((row) => row.summary === "Remote DELETE")).toBe(
    true,
  );
});

test("the private entry point refuses CI and extra arguments without echoing inputs", async () => {
  const entry = "e2e/calendar-verification/verify-google-writes.ts";

  for (const args of [[], ["example-invalid-argument"]]) {
    const invocation = promisify(execFile)(process.execPath, [entry, ...args], {
      env: { FRIDGEDOOR_GOOGLE_TRIAL: test.info().outputDir, ...(!args.length && { CI: "1" }) },
    });

    await expect(invocation).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: "Private Google trial refused. Check local configuration and approval.\n",
    });
  }
});

for (const series of ["timed", "all-day"] as const) {
  test(
    "checks a disposable " + series + " series against Google and the household mirror",
    async () => {
      const info = test.info();
      await mkdir(info.outputDir, { recursive: true });
      const { fake, options } = await trialFixture(info.outputDir);

      const report = await roundTrip({
        ...options,
        series,
        agenda: async () => ({ verified: true, clean: true }),
      });

      expect(report).toEqual({
        status: "passed",
        stage: "finished",
        checks: [
          "preflight",
          "create",
          "series-edit",
          "stale",
          "move-instance",
          "resize-instance",
          "cancel-instance",
          "cleanup-series",
          "agenda",
        ],
        lockRetained: false,
      });
      expect(fake.committed).toHaveLength(7);
      expect(new Set(fake.committed).size).toBe(2);
      expect(
        fake
          .snapshot(options.pin.remoteId)
          .filter((event) => event.status !== "cancelled")
          .map((event) => event.id),
      ).toEqual(["fixture"]);
    },
  );
}

for (const lost of [true, false]) {
  test(
    "retains a trial series after " + (lost ? "a lost insert" : "a peer edit before moving"),
    async () => {
      const info = test.info();
      await mkdir(info.outputDir, { recursive: true });
      const { fake, options } = await trialFixture(info.outputDir);

      if (lost) fake.loseNextWrite();

      const run = () =>
        roundTrip({
          ...options,
          series: "timed",
          agenda: async ({ occurrence }) => {
            if (occurrence.uid !== options.pin.occurrence.uid) fake.raceNextWrite();

            return { verified: true, clean: true };
          },
        });

      expect(await run()).toMatchObject({
        status: "failed",
        stage: lost ? "create" : "move-instance",
        lockRetained: true,
      });
      expect(fake.committed).toHaveLength(lost ? 1 : 3);
      expect(fake.requests.filter((row) => row.method === "DELETE")).toEqual([]);
      const reads = fake.requests.length;
      expect(await run()).toMatchObject({ stage: "lock", lockRetained: true });
      expect(fake.requests).toHaveLength(reads);
    },
  );
}

test("a competing change at conditional series cleanup retains the master and blocks a new run", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });

  const fake = makeFakeGoogle(({ method }) => {
    if (method === "DELETE" && fake.committed.length === 6) fake.raceNextWrite();
  });

  const { options } = await trialFixture(info.outputDir, fake);

  const run = () =>
    roundTrip({
      ...options,
      series: "all-day",
      agenda: async () => ({ verified: true, clean: true }),
    });

  expect(await run()).toMatchObject({
    status: "failed",
    stage: "cleanup-series",
    lockRetained: true,
  });
  expect(fake.committed).toHaveLength(6);
  const events = fake.snapshot(options.pin.remoteId);
  expect(events.some((event) => event.summary === "Remote DELETE" && event.recurrence)).toBe(true);
  expect(
    events.some(
      (event) => event.id === "fixture" && event.summary === options.pin.occurrence.title,
    ),
  ).toBe(true);
  const count = fake.requests.length;
  expect(await run()).toMatchObject({ stage: "lock", lockRetained: true });
  expect(fake.requests).toHaveLength(count);
});

test("declines a nonempty series window without posting or deleting", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  const { options, fake } = await trialFixture(info.outputDir);
  fake.putEvent(options.pin.remoteId, {
    id: "unrelated",
    iCalUID: "unrelated",
    summary: "Another appointment",
    start: { date: "2025-03-08" },
    end: { date: "2025-03-09" },
  });

  const report = await roundTrip({
    ...options,
    series: "timed",
    agenda: async () => ({ verified: true, clean: true }),
  });

  expect(report).toMatchObject({ status: "failed", stage: "preflight", lockRetained: false });
  expect(fake.committed).toHaveLength(0);
  expect(fake.requests.some((row) => row.path.includes("/events") && row.method !== "GET")).toBe(
    false,
  );
});
