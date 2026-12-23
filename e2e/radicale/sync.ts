import { expect, test as base, type APIResponse } from "@playwright/test";
import { Schema } from "effect";
import { fork, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Occurrence } from "../../packages/calendar/src/model-entry.ts";
import { CalDavAccount, CalDavCalendar } from "../../packages/domain/src/caldav.ts";
import { StoredCalendar, StoredEvent } from "../../packages/domain/src/calendar.ts";

const parsePort = Schema.decodeUnknownSync(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
);

async function serve(
  child: ChildProcess,
  port: Promise<unknown>,
  use: (origin: string) => Promise<void>,
) {
  const closed = once(child, "close");

  try {
    const ready = await Promise.race([
      port,
      closed.then(([code]) => {
        throw new Error(`Test server exited before startup (${code})`);
      }),
    ]);

    await use(`http://127.0.0.1:${parsePort(ready)}`);
  } finally {
    child.kill("SIGTERM");
    const deadline = setTimeout(() => child.kill("SIGKILL"), 3000);

    try {
      await closed;
    } finally {
      clearTimeout(deadline);
    }
  }
}

const auth = { Authorization: `Basic ${Buffer.from("fixture:disposable").toString("base64")}` };

const test = base.extend<{ household: string; dav: string }>({
  household: async ({ page }, use) => {
    const child = fork("apps/server/test/isolated-household-server.ts", [], {
      env: { NODE_ENV: "test", CALENDAR_ALLOWED_HOSTS: "127.0.0.1", DATABASE_URL: ":memory:" },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });

    const ready = once(child, "message", { signal: AbortSignal.timeout(8000) });

    await serve(
      child,
      ready.then(([port]) => port),
      async (origin) => {
        try {
          await use(origin);
        } finally {
          await page.close();
        }
      },
    );
  },
  dav: async ({ request }, use) => {
    const cwd = await mkdtemp(join(tmpdir(), "fridgedoor-radicale-"));

    try {
      const script = fileURLToPath(new URL("./server.py", import.meta.url));

      const child = spawn("python3", ["-I", script], {
        cwd,
        env: { PATH: process.env["PATH"] },
        stdio: ["ignore", "pipe", "inherit"],
      });

      const lines = createInterface({ input: child.stdout });
      const ready = once(lines, "line", { signal: AbortSignal.timeout(8000) });

      await serve(
        child,
        ready.then(([port]) => Number(port)),
        async (origin) => {
          const collection = `${origin}/fixture/music/`;

          const created = await request.fetch(collection, {
            method: "MKCALENDAR",
            headers: { ...auth, "Content-Type": "application/xml" },
            data: collectionXml,
          });

          expect(created.status(), await created.text()).toBe(201);
          await use(collection);
        },
      );
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
});

async function read<A>(response: APIResponse, schema: Schema.Decoder<A>, status = 200) {
  expect(response.status(), await response.text()).toBe(status);

  return Schema.decodeUnknownSync(schema)(await response.json());
}

const collectionXml = `<c:mkcalendar xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:">
  <d:set><d:prop><d:displayname>Music</d:displayname></d:prop></d:set>
</c:mkcalendar>`;

const appointment = (title: string, hour: "08" | "09") =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Fridgedoor//Radicale test//EN",
    "BEGIN:VEVENT",
    "UID:practice",
    "DTSTAMP:20261001T130000Z",
    `DTSTART:20261101T${hour}1000Z`,
    `DTEND:20261101T${hour}4000Z`,
    `SUMMARY:${title}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

test("mirrors changes from an independent CalDAV server", async ({
  dav: collection,
  household,
  request,
  page,
}) => {
  const resource = `${collection}practice.ics`;
  const headers = { ...auth, "Content-Type": "text/calendar" };

  const initial = await request.put(resource, {
    headers: { ...headers, "If-None-Match": "*" },
    data: appointment("Piano rehearsal", "08"),
  });

  expect(initial.status()).toBe(201);

  const accounts = `${household}/api/caldav/accounts`;

  const account = await read(
    await request.post(accounts, {
      data: {
        kind: "generic",
        username: "fixture",
        password: "disposable",
        baseUrl: new URL(collection).origin,
      },
    }),
    CalDavAccount,
    201,
  );

  const discovered = await read(
    await request.get(`${accounts}/${account.id}/calendars`),
    Schema.Array(CalDavCalendar),
  );

  expect(discovered).toMatchObject([
    { href: collection, displayName: "Music", supportsSyncCollection: true },
  ]);

  const calendars = `${household}/api/calendars`;
  const calendar = `${calendars}/music`;

  const linked = await read(
    await request.post(calendars, {
      data: {
        value: { id: "music", name: "Music", colour: "#27634c", timeZone: "America/Los_Angeles" },
        source: "caldav",
        caldav: { accountId: account.id, href: collection },
        ownerId: null,
        enabled: false,
      },
    }),
    StoredCalendar,
    201,
  );

  expect(linked.sync?.lastError).toBeNull();

  const occurrences = async () =>
    read(
      await request.get(`${household}/api/occurrences`, {
        params: {
          calendars: "music",
          timeZone: "America/Los_Angeles",
          from: "2026-11-01T07:00:00Z",
          to: "2026-11-02T08:00:00Z",
        },
      }),
      Schema.Array(Occurrence),
    );

  expect(await occurrences()).toMatchObject([
    { uid: "practice", startInstant: "2026-11-01T08:10:00Z" },
  ]);

  const subscribed = page.waitForResponse(
    (response) => response.url() === `${household}/api/changes` && response.ok(),
  );

  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === household ? route.continue() : route.abort(),
  );
  await page.goto(`${household}/calendar?date=2026-11-01&calendarView=agenda`);
  await subscribed;
  const original = page.getByRole("button", { name: /Piano rehearsal/ });
  const revision = page.getByRole("button", { name: /Violin rehearsal/ });
  await expect(original).toBeVisible();

  const refresh = async () => {
    const result = await read(await request.post(`${calendar}/refresh`), StoredCalendar);
    expect(result.sync?.lastError).toBeNull();

    return read(await request.get(`${calendar}/events`), Schema.Array(StoredEvent));
  };

  const etag = initial.headers()["etag"];

  if (!etag) throw new Error("Missing initial ETag");

  const updated = await request.put(resource, {
    headers: { ...headers, "If-Match": etag },
    data: appointment("Violin rehearsal", "09"),
  });

  expect(updated.status()).toBe(204);

  const stale = { ...headers, "If-Match": etag };
  expect(
    (await request.put(resource, { headers: stale, data: appointment("Stale", "08") })).status(),
  ).toBe(412);
  expect((await request.delete(resource, { headers: stale })).status()).toBe(412);

  const events = await refresh();

  expect(await occurrences()).toMatchObject([
    { uid: "practice", startInstant: "2026-11-01T09:10:00Z" },
  ]);
  expect(events).toMatchObject([
    { value: { event: { uid: "practice", title: "Violin rehearsal" } } },
  ]);
  await expect(revision).toBeVisible();
  await expect(original).toHaveCount(0);
  expect(await refresh()).toEqual(events);

  const current = updated.headers()["etag"];

  if (!current || current === etag) throw new Error("Expected the revised ETag");

  const removed = await request.delete(resource, { headers: { ...auth, "If-Match": current } });

  expect(removed.ok()).toBe(true);
  expect((await request.get(resource, { headers: auth })).status()).toBe(404);
  expect(await refresh()).toEqual([]);
  expect(await occurrences()).toEqual([]);
  await expect(revision).toHaveCount(0);
});
