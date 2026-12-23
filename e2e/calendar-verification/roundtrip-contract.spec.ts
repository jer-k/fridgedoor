import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
import { trialFixture } from "../../apps/server/test/calendar-verification/trial-fixture.ts";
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
