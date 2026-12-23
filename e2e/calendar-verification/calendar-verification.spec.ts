import { expect, type APIRequestContext } from "@playwright/test";
import { Schema } from "effect";
import { mkdir } from "node:fs/promises";
import {
  caldavUsername,
  remoteCalDavHref,
  remoteGoogleId,
  timeZone,
  titles,
} from "../../apps/server/test/calendar-harness/scenario.ts";
import { CalDavAccount } from "../../packages/domain/src/caldav.ts";
import { GoogleAccount } from "../../packages/domain/src/google.ts";
import { test } from "../support/calendar-harness.ts";
import { verifyAgenda } from "./agenda.ts";
import { jobs, type Job } from "./config.ts";
import { build, configFor } from "./fixture-config.ts";
import { runVerification } from "./run.ts";

test.use({ trace: "off", screenshot: "off", video: "off" });

async function connectFixture(
  request: APIRequestContext,
  origin: string,
  job: Job,
  credential: string,
) {
  const google = job === "verify-google";
  const provider = google ? "google" : "caldav";

  const account = await request.post(`${origin}/api/${provider}/accounts`, {
    data: google
      ? { refreshToken: credential }
      : {
          kind: "icloud",
          username: caldavUsername,
          password: credential,
        },
  });

  expect(account.status()).toBe(201);

  const { id, updatedAt } = Schema.decodeUnknownSync(Schema.Union([GoogleAccount, CalDavAccount]))(
    await account.json(),
  );

  const link = google
    ? { google: { accountId: id, calendarId: remoteGoogleId } }
    : { caldav: { accountId: id, href: remoteCalDavHref } };

  const linked = await request.post(`${origin}/api/calendars`, {
    data: {
      ...link,
      source: provider,
      enabled: false,
      ownerId: null,
      value: { id: "verification-fixture", name: "Fixture calendar", colour: "#27634c", timeZone },
    },
  });

  expect(linked.status()).toBe(201);

  return { accountId: id, accountUpdatedAt: updatedAt };
}

for (const job of jobs) {
  test.describe(job, () => {
    test.use({ provider: job === "verify-google" ? "google" : "caldav" });

    test("verifies the approved restricted app and its Agenda", async ({
      calendarHarness,
      request,
      playwright,
      browserName,
    }, info) => {
      const { origin, credential } = calendarHarness;

      if (credential === undefined) throw new Error("Missing fake credential");

      const identity = await connectFixture(request, origin, job, credential);
      await calendarHarness.restartForVerification();
      await mkdir(info.outputDir, { recursive: true });

      const report = await runVerification(job, {
        directory: info.outputDir,
        load: async () => configFor(calendarHarness.origin, job, identity),
        agenda: (input, deadline) =>
          verifyAgenda(input, deadline, playwright[browserName], info.project.use.viewport),
      });

      expect(report).toMatchObject({
        job,
        build,
        stage: "finished",
        status: "passed",
        cleanup: "complete",
        checks: [
          "build",
          "identity",
          "first-refresh",
          "first-occurrence",
          "second-identity",
          "second-refresh",
          "stability",
          "agenda",
        ],
      });

      expect(JSON.stringify(report)).not.toContain(identity.accountId);
      expect(JSON.stringify(report)).not.toContain(credential);
      expect(JSON.stringify(report)).not.toContain(titles.series);
    });
  });
}
