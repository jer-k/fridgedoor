import { expect, test } from "@playwright/test";
import { Predicate, Schema } from "effect";
import { execFile } from "node:child_process";
import { createServer, type ServerResponse } from "node:http";
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { UtcValue } from "../../packages/calendar/src/model-entry.ts";
import { SubscriptionFeedError } from "../../packages/domain/src/calendar.ts";
import {
  remoteCalDavHref,
  remoteGoogleId,
  timeZone,
  titles,
} from "../../apps/server/test/calendar-harness/scenario.ts";
import { verifyAgenda } from "./agenda.ts";
import { decodeConfig, readPins } from "./config.ts";
import { build, configFor, updatedAt } from "./fixture-config.ts";
import { approvedHttp } from "./http.ts";
import { readReport } from "./report.ts";
import { runVerification } from "./run.ts";

test.use({ trace: "off", screenshot: "off", video: "off" });

const privateTitle = "Fixture rehearsal";

type Respond = (path: string, method: string | undefined, response: ServerResponse) => void;

async function loopback(respond: Respond, use: (origin: string) => Promise<void>) {
  const server = createServer((request, response) =>
    respond(request.url ?? "", request.method, response),
  );

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const address = server.address();

    if (!address || Predicate.isString(address)) throw new Error("Missing loopback address");

    await use(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function json(response: ServerResponse, data: Schema.Json, revision = build) {
  response.writeHead(200, { "content-type": "application/json", "X-Fridgedoor-Build": revision });
  response.end(JSON.stringify(data));
}

const health = { status: "ok", database: "sqlite" };

const calendar = {
  value: { id: "verification-fixture", name: privateTitle, colour: "#27634c", timeZone },
  source: "caldav",
  ownerId: null,
  version: "fixture-version",
  caldav: { accountId: "account-fixture", href: remoteCalDavHref },
};

const account = {
  id: "account-fixture",
  kind: "icloud",
  username: "private-fixture@example.test",
  baseUrl: "https://caldav.icloud.com/",
  createdAt: updatedAt,
  updatedAt,
};

const noAgenda = async () => ({ verified: false, clean: true });

test("rejects mismatched build, calendar, collection and current account with zero refreshes", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  let refreshes = 0;
  let revision = "b".repeat(40);
  let storedAccount = account;
  let storedCalendar = calendar;

  await loopback(
    (path, method, response) => {
      if (method === "POST") refreshes++;

      if (path === "/api/health") {
        json(response, health, revision);

        return;
      }

      json(response, path === "/api/caldav/accounts" ? [storedAccount] : storedCalendar);
    },
    async (origin) => {
      const job = "verify-icloud";

      const options = {
        directory: info.outputDir,
        load: async () => configFor(origin, job),
        agenda: noAgenda,
      };

      expect((await runVerification(job, options)).stage).toBe("build");
      revision = build;

      for (const mismatch of [
        { ...account, kind: "generic" },
        { ...account, id: "another-account" },
        { ...account, updatedAt: "2026-01-02T00:00:00Z" },
        { ...account, baseUrl: "https://another.icloud.com/" },
      ]) {
        storedAccount = mismatch;
        const report = await runVerification(job, options);

        expect(report).toMatchObject({ stage: "identity", cleanup: "complete" });
        expect(JSON.stringify(report)).not.toContain(account.username);
      }

      storedAccount = account;

      for (const mismatch of [
        { ...calendar, value: { ...calendar.value, id: "wrong-calendar" } },
        { ...calendar, source: "google" },
        { ...calendar, caldav: { ...calendar.caldav, href: "https://calendar.icloud.com/wrong/" } },
        { ...calendar, caldav: { ...calendar.caldav, accountId: "wrong-account" } },
      ]) {
        storedCalendar = mismatch;
        expect((await runVerification(job, options)).stage).toBe("identity");
      }

      expect(refreshes).toBe(0);
    },
  );
});

test("rejects redirects, applies response bounds, and serializes overlapping jobs", async () => {
  const info = test.info();
  await mkdir(info.outputDir, { recursive: true });
  let mode = "redirect";
  let escaped = 0;
  let firstResponse: ServerResponse | undefined;
  const arrived = Promise.withResolvers<void>();

  await loopback(
    (path, _method, response) => {
      if (path !== "/api/health") {
        escaped++;
        response.end();

        return;
      }

      if (mode === "redirect") {
        response.writeHead(302, { location: "/escaped" });
        response.end();
      } else if (mode === "oversized") {
        response.writeHead(200, {
          "content-type": "application/json",
          "X-Fridgedoor-Build": build,
        });
        response.end("x".repeat(1024 * 1024 + 1));
      } else {
        firstResponse = response;
        arrived.resolve();
      }
    },
    async (origin) => {
      const options = {
        directory: info.outputDir,
        load: async () => configFor(origin, "verify-google"),
        agenda: noAgenda,
      };

      expect((await runVerification("verify-google", options)).stage).toBe("build");
      expect(escaped).toBe(0);
      mode = "oversized";
      expect((await runVerification("verify-google", options)).stage).toBe("build");
      mode = "slow";

      const firstJob = runVerification("verify-google", options);
      await arrived.promise;

      const otherJob = await runVerification("verify-icloud", {
        ...options,
        load: async () => configFor(origin, "verify-icloud"),
      });

      expect(otherJob).toMatchObject({ stage: "lock", cleanup: "not-needed" });

      const elapsed = await firstJob;

      expect(elapsed).toMatchObject({ stage: "build", cleanup: "complete" });
      expect(elapsed.elapsedMs).toBeLessThan(5000);
      expect(escaped).toBe(0);
      firstResponse?.end();
    },
  );
});

test("loads only private pins and rejects caller arguments without echoing them", async () => {
  const info = test.info();
  const directory = info.outputPath("pins");
  await mkdir(directory, { mode: 0o700, recursive: true });
  const config = configFor("http://127.0.0.1:12345", "verify-google");
  const contents = JSON.stringify(config);
  const target = join(directory, "target.json");
  const file = join(directory, "config.json");

  await writeFile(target, contents, { mode: 0o600 });
  await symlink(target, file);
  await expect(readPins(directory)).rejects.toThrow();
  await writeFile(target, contents);
  await expect(readPins(directory)).rejects.toThrow();

  const real = info.outputPath("private");
  await mkdir(real, { mode: 0o700 });
  await writeFile(join(real, "config.json"), contents, { mode: 0o644 });
  await chmod(join(real, "config.json"), 0o644);
  await expect(readPins(real)).rejects.toThrow();
  await chmod(join(real, "config.json"), 0o600);
  expect(await readPins(real)).toEqual(config);

  expect(() =>
    decodeConfig(configFor("http://127.0.0.1:12345", "verify-google", { calendarId: ".." })),
  ).toThrow();
  expect(() => decodeConfig(configFor("http://user@127.0.0.1:12345", "verify-google"))).toThrow();

  const invocation = promisify(execFile)(process.execPath, [
    "e2e/calendar-verification/cli.ts",
    "verify-google",
    "private-value-to-redact",
  ]);

  await expect(invocation).rejects.toMatchObject({ code: 1, stderr: "" });

  try {
    await invocation;
  } catch (error) {
    const output = Schema.decodeUnknownSync(Schema.Struct({ stdout: Schema.String }))(error);
    const report = readReport(JSON.parse(output.stdout));

    expect(report).toMatchObject({ job: null, stage: "invocation", cleanup: "not-needed" });
    expect(output.stdout).not.toContain("private-value-to-redact");
  }
});

const google = {
  ...calendar,
  source: "google",
  google: { accountId: "account-fixture", calendarId: remoteGoogleId },
};

const googleAccount = {
  id: "account-fixture",
  email: "private-google-fixture@example.test",
  createdAt: updatedAt,
  updatedAt,
};

const knownStart = "2026-03-01T16:00:00Z";

const knownEnd = "2026-03-01T17:00:00Z";

const syntheticEvent = {
  uid: "rehearsal",
  calendarId: calendar.value.id,
  title: titles.series,
  start: UtcValue.make({ value: knownStart }),
};

const syntheticOccurrence = {
  id: "rehearsal-first",
  uid: syntheticEvent.uid,
  recurrenceId: syntheticEvent.start,
  start: syntheticEvent.start,
  end: UtcValue.make({ value: knownEnd }),
  startInstant: knownStart,
  endInstant: knownEnd,
  overridden: false,
  event: syntheticEvent,
};

const refreshedCalendar = {
  ...google,
  sync: {
    enabled: false,
    pollIntervalSeconds: 300,
    lastSyncAt: updatedAt,
    lastError: null,
    nextAttemptAt: null,
  },
};

test("rejects Google pin mismatches before any refresh", async () => {
  const { outputDir } = test.info();
  await mkdir(outputDir, { recursive: true });
  let refreshes = 0;

  await loopback(
    (path, method, response) => {
      if (method === "POST") refreshes++;

      if (path === "/api/health") json(response, health);
      else if (path === "/api/google/accounts") json(response, [googleAccount]);
      else json(response, google);
    },
    async (origin) => {
      for (const pins of [
        { remoteId: "other-google-calendar@example.test" },
        { accountId: "relinked-google-account" },
        { calendarId: "different-local-calendar" },
      ]) {
        const report = await runVerification("verify-google", {
          directory: outputDir,
          load: async () => configFor(origin, "verify-google", pins),
          agenda: noAgenda,
        });

        expect(report).toMatchObject({ stage: "identity", cleanup: "complete" });
        expect(JSON.stringify(report)).not.toContain(googleAccount.email);
      }

      expect(refreshes).toBe(0);
    },
  );
});

for (const failure of ["relinked", "lost-first", "lost-second", "confirmed"] as const) {
  test(`blocks unsafe refresh continuation when the first or second result is ${failure}`, async () => {
    const { outputDir } = test.info();
    await mkdir(outputDir, { recursive: true });
    let requests = 0;
    let refreshes = 0;

    await loopback(
      (path, method, response) => {
        requests++;

        if (method === "POST") {
          refreshes++;

          if (
            (failure === "lost-first" && refreshes === 1) ||
            (failure === "lost-second" && refreshes === 2)
          ) {
            response.destroy();

            return;
          }

          if (failure === "confirmed") {
            response.writeHead(422, {
              "content-type": "application/json",
              "X-Fridgedoor-Build": build,
            });
            response.end(JSON.stringify(new SubscriptionFeedError({ message: privateTitle })));

            return;
          }

          json(response, refreshedCalendar);

          return;
        }

        if (path === "/api/health") json(response, health);
        else if (path === "/api/google/accounts") {
          json(response, [
            failure === "relinked" && refreshes > 0
              ? { ...googleAccount, updatedAt: "2026-01-02T00:00:00Z" }
              : googleAccount,
          ]);
        } else if (path.includes("/events/")) {
          json(response, {
            version: "event-version",
            value: { event: syntheticEvent, overrides: [] },
          });
        } else if (path.startsWith("/api/occurrences?")) {
          json(response, [syntheticOccurrence]);
        } else json(response, google);
      },
      async (origin) => {
        const options = {
          directory: outputDir,
          load: async () => configFor(origin, "verify-google"),
          agenda: noAgenda,
        };

        const first = await runVerification("verify-google", options);

        if (failure === "relinked") {
          expect(first).toMatchObject({ stage: "second-identity", cleanup: "complete" });
          expect(refreshes).toBe(1);

          return;
        }

        if (failure === "confirmed") {
          expect(first).toMatchObject({ stage: "first-refresh", cleanup: "complete" });
          expect(JSON.stringify(first)).not.toContain(privateTitle);
          expect((await runVerification("verify-google", options)).stage).toBe("first-refresh");
          expect(refreshes).toBe(2);

          return;
        }

        const expected = failure === "lost-first" ? 1 : 2;
        expect(first).toMatchObject({
          stage: expected === 1 ? "first-refresh" : "second-refresh",
          cleanup: "unconfirmed",
        });
        expect(refreshes).toBe(expected);

        const before = requests;
        expect(
          await runVerification("verify-icloud", {
            ...options,
            load: async () => configFor(origin, "verify-icloud"),
          }),
        ).toMatchObject({ stage: "lock", cleanup: "not-needed" });
        expect(requests).toBe(before);
        expect(refreshes).toBe(expected);
      },
    );
  });
}

const agendaButton = (title: string, location = "") =>
  `<button>
    <span data-part="event-time"><bdi class="fd-agenda-clock">8:00 AM</bdi></span>
    <span data-part="event-title"><bdi>${title}</bdi></span>
    <span>${location}</span>
  </button>`;

for (const scenario of [
  "duplicate-title",
  "hidden-duplicate",
  "location-only",
  "wrong-calendar",
] as const) {
  test(`rejects a ${scenario} Agenda match`, async () => {
    const occurrence =
      scenario === "wrong-calendar"
        ? { ...syntheticOccurrence, event: { ...syntheticEvent, calendarId: "wrong-calendar" } }
        : syntheticOccurrence;

    const button =
      scenario === "location-only"
        ? agendaButton("Different event", titles.series)
        : agendaButton(titles.series);

    const markup = scenario === "duplicate-title" ? button + button : button;
    let occurrenceReads = 0;

    await loopback(
      (path, _method, response) => {
        if (path === "/api/occurrences") {
          occurrenceReads++;

          const duplicate =
            scenario === "hidden-duplicate"
              ? {
                  uid: "all-day",
                  id: "other",
                  event: {
                    ...syntheticEvent,
                    calendarId: "wrong-calendar",
                    title: `  ${titles.series.replace(" ", "  ")}  `,
                  },
                }
              : {
                  ...occurrence,
                  id: "other",
                  event: { ...syntheticEvent, calendarId: "wrong-calendar" },
                };

          json(
            response,
            scenario === "duplicate-title" || scenario === "hidden-duplicate"
              ? [occurrence, duplicate]
              : [occurrence],
          );

          return;
        }

        response.writeHead(200, { "content-type": "text/html", "X-Fridgedoor-Build": build });
        response.end(`<!doctype html><section aria-label="Agenda"></section>
        <script>
          fetch('/api/occurrences').then(response => response.json()).then(() => {
            document.querySelector('section').innerHTML = ${JSON.stringify(markup)};
          });
        </script>`);
      },
      async (origin) => {
        const config = configFor(origin, "verify-google");
        const deadline = AbortSignal.timeout(12_000);

        const result = await verifyAgenda(
          {
            http: approvedHttp(config, deadline),
            origin,
            date: "2026-03-01",
            calendarId: syntheticEvent.calendarId,
            occurrenceId: syntheticOccurrence.id,
            occurrence: {
              uid: syntheticEvent.uid,
              title: syntheticEvent.title,
              startInstant: knownStart,
              timeZone,
            },
          },
          deadline,
        );

        expect(result).toEqual({ verified: false, clean: true });
        expect(occurrenceReads).toBe(1);
      },
    );
  });
}
