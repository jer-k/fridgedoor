import { expect, it } from "@effect/vitest";
import { zoned } from "@fridgedoor/calendar/testing";
import { DateValue, TimedOccurrence } from "@fridgedoor/calendar/model";
import { StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Redacted, Schema } from "effect";
import type { Observation } from "everystate";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { allowed, config, credentials } from "../admin/admin-fixture.ts";
import { replay } from "./calendar-spec.ts";
import { trialFixture } from "./trial-fixture.ts";
import { trialApp } from "./google-trial.ts";

const zone = "America/Los_Angeles";

const base = "/api/calendars/practice";

const writes = base + "/google-events";

const appt = (day: string, hour: number, title = "Practice") => ({
  title,
  start: zoned(day + "T" + String(hour).padStart(2, "0") + ":00:00", zone),
  end: zoned(day + "T" + String(hour + 1).padStart(2, "0") + ":00:00", zone),
});

const appointment = appt("2025-03-08", 9);

type Fixture = Awaited<ReturnType<typeof trialFixture>>;

async function run(
  use: (app: ReturnType<typeof trialApp>, fixture: Fixture) => Promise<void>,
  admin = false,
) {
  const directory = await mkdtemp(join(tmpdir(), "fd-replay-"));

  try {
    const fixture = await trialFixture(directory);

    const app = admin
      ? trialApp(fixture.options, undefined, config)
      : trialApp(fixture.options, fixture.options.pin);

    try {
      await use(app, fixture);
    } finally {
      await app.dispose();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

it("replays two independent grants, stale and unauthorized requests, revocation and reconnect", async () => {
  await run(async (app, { options, fake }) => {
    const { accountId, accountUpdatedAt, linkId } = options.pin;
    const second = "/api/calendars/second";
    const remote = "classes@example.test";
    fake.addCalendar(remote, { timeZone: zone, primary: false });

    const other = await app.api("/api/calendars", StoredCalendar, "POST", {
      value: { id: "second", name: "Classes", colour: "#899922", timeZone: zone },
      source: "google",
      enabled: false,
      ownerId: null,
      google: { accountId, calendarId: remote },
    });

    if (!other.googleLinkId) throw new Error("Missing second link");
    const read = (url: string) => app.api(url, StoredCalendar);

    const snapshot = async () => ({
      a: !!(await read(base)).googleWrites,
      b: !!(await read(second)).googleWrites,
    });

    const trace: Observation[] = [{ state: await snapshot() }];

    async function grant(
      which: string,
      id: string,
      enabled: boolean,
      admin: boolean,
      fresh: boolean,
      eligible: boolean,
    ) {
      const url = which === "a" ? base : second;

      const response = await app.request(
        url + "/google-writes",
        "PUT",
        { enabled, linkId: id, accountUpdatedAt },
        admin ? allowed : credentials,
      );

      trace.push({
        action: "Grant",
        params: [which, enabled, admin, fresh, eligible],
        state: { ...(await snapshot()), status: response.status },
      });
    }

    await grant("a", linkId, true, false, true, true);
    await grant("a", linkId, true, true, true, true);
    await grant("a", linkId, false, true, false, true);
    const granted = (await read(base)).googleLinkId;

    if (!granted || granted === linkId) throw new Error("Link did not rotate");
    await grant("a", granted, false, false, true, true);
    await grant("b", other.googleLinkId, true, true, true, true);

    const post = async (id: string, fresh: boolean, role: boolean) => {
      const response = await app.request(writes, "POST", {
        linkId: id,
        requestId: crypto.randomUUID(),
        event: appointment,
      });

      trace.push({
        action: "Publish",
        params: ["a", fresh, role, true],
        state: { ...(await snapshot()), status: response.status },
      });
    };

    await post(linkId, false, true);
    fake.setRole("reader");
    await post(granted, true, false);
    await grant("a", granted, false, true, true, false);
    expect(fake.committed).toHaveLength(0);

    const connected = await app.request("/api/google/accounts", "POST", {
      refreshToken: Redacted.value(fake.issueRefreshToken()),
    });

    trace.push({ action: "Reconnect", state: { ...(await snapshot()), status: connected.status } });
    await replay("Access", trace, 3, { b: true });
  }, true);
});

it("replays a lost insert, rejected retry, exact replay, peer conflict and reviewed removal", async () => {
  await run(async (app, { fake, options }) => {
    const { linkId, remoteId } = options.pin;
    const create = { requestId: crypto.randomUUID(), linkId, event: appointment };
    const trace: Observation[] = [];
    const remote = () => fake.snapshot(remoteId).find((item) => item.id !== "fixture");

    const snapshot = async () => {
      const copy = (await app.api(base + "/events", Schema.Array(StoredEvent))).find(
        (item) => item.value.event.uid !== "fixture",
      );

      const version = (name?: string) =>
        name === "Peer"
          ? 3
          : name === "Practice"
            ? 1
            : name === undefined
              ? fake.committed.length > 1
                ? 4
                : 0
              : -1;

      return {
        remote: version(remote()?.summary),
        mirror: version(copy?.value.event.title),
        inserts: fake.committed.length - (remote()?.status === "cancelled" ? 1 : 0),
      };
    };

    trace.push({ state: await snapshot() });

    const record = async (action: string, params: (boolean | number)[], response: Response) => {
      trace.push({
        action,
        ...(params.length && { params }),
        state: { ...(await snapshot()), status: response.status },
      });
    };

    fake.loseNextWrite();
    await record("Create", [true, true], await app.request(writes, "POST", create));
    fake.setRole("reader");
    await record("Reject", [], await app.request(writes, "POST", create));
    fake.setRole("owner");
    await record("Create", [true, false], await app.request(writes, "POST", create));
    await record(
      "Create",
      [false, false],
      await app.request(writes, "POST", { ...create, event: { ...appointment, title: "Other" } }),
    );
    const before = remote();

    if (!before?.iCalUID) throw new Error("Missing provider event");
    const suffix = "/" + encodeURIComponent(before.iCalUID);
    const read = () => app.api(base + "/events" + suffix, StoredEvent);
    const saved = await read();
    fake.putEvent(remoteId, { ...before, summary: "Peer" });
    trace.push({ action: "Peer", state: await snapshot() });

    const remove = (version: string) =>
      app.request(writes + suffix + "?" + new URLSearchParams({ version, linkId }), "DELETE");

    await record("Change", [4, 1, false], await remove(saved.version));
    const latest = await read();
    expect(latest.value.event.title).toBe("Peer");
    await record("Change", [4, 1, false], await remove(saved.version));
    fake.loseNextWrite();
    await record("Change", [4, 3, true], await remove(latest.version));
    await record("Refresh", [], await app.request(base + "/refresh", "POST"));
    await replay("Delivery", trace, 4, { inserts: 2 });
  });
});

it("replays a Google exception across DST, stale edit, whole-series refusal and cancellation", async () => {
  await run(async (app, { options }) => {
    const { linkId } = options.pin;

    const created = await app.api(writes, StoredEvent, "POST", {
      requestId: crypto.randomUUID(),
      linkId,
      event: { ...appointment, rrule: { freq: "DAILY" } },
    });

    const suffix = "/" + encodeURIComponent(created.value.event.uid);
    const endpoint = writes + suffix;
    const read = () => app.api(base + "/events" + suffix, StoredEvent);
    const trace: Observation[] = [{ state: { revision: 0 } }];
    const day = "2025-03-09";
    const slot = { linkId, scope: "this" as const, recurrenceId: "2025-03-09T16:00:00Z" };

    async function window(key: number, low: number, high: number) {
      const date = "2025-03-" + String(7 + key).padStart(2, "0");

      const instant = (hour: number) =>
        Temporal.PlainDateTime.from(date + "T" + String(hour).padStart(2, "0") + ":00:00")
          .toZonedDateTime(zone)
          .toInstant()
          .toString();

      const range = new URLSearchParams({
        calendars: "practice",
        timeZone: zone,
        from: instant(low),
        to: instant(high),
      });

      const all = await app.api("/api/occurrences?" + range, Schema.Array(TimedOccurrence));

      if (key === 2 && low === 13)
        expect(all.map((row) => row.uid)).toEqual([options.pin.occurrence.uid]);
      const rows = all.filter((row) => row.uid !== options.pin.occurrence.uid);
      trace.push({ action: "Window", params: [key, low, high], state: { count: rows.length } });

      return rows[0];
    }

    const first = await window(1, 9, 10);
    expect(first?.startInstant).toBe("2025-03-08T17:00:00Z");
    const original = await window(2, 9, 10);
    expect(original?.startInstant).toBe(slot.recurrenceId);

    const result = await app.request(endpoint, "PUT", {
      ...slot,
      version: created.version,
      event: appt(day, 11),
    });

    const moved = await read();
    expect(moved.version).not.toEqual(created.version);
    trace.push({
      action: "Edit",
      params: [2, 11, 0],
      state: { status: result.status, revision: 1 },
    });
    await window(2, 9, 11);
    expect((await window(2, 11, 12))?.id).toEqual(original?.id);

    const remove = (version: string) =>
      app.request(endpoint + "?" + new URLSearchParams({ ...slot, version }), "DELETE");

    const stale = await remove(created.version);
    trace.push({ action: "Edit", params: [2, 0, 0], state: { status: stale.status } });

    const whole = await app.request(
      endpoint + "?" + new URLSearchParams({ linkId, version: moved.version, scope: "series" }),
      "DELETE",
    );

    trace.push({ action: "Whole", params: [0], state: { status: whole.status } });
    expect((await read()).version).toBe(moved.version);
    await window(2, 11, 12);

    const resize = await app.request(endpoint, "PUT", {
      ...slot,
      version: moved.version,
      event: { ...appt(day, 11), end: appt(day, 12).end },
    });

    const resized = await read();
    expect(resized.version).not.toEqual(moved.version);
    trace.push({ action: "Resize", params: [2, 1], state: { status: resize.status, revision: 2 } });
    expect((await window(2, 12, 13))?.id).toEqual(original?.id);
    await window(2, 13, 14);
    await window(1, 10, 11);
    await window(3, 10, 11);
    const removed = await remove(resized.version);
    trace.push({ action: "Edit", params: [2, 0, 2], state: { status: removed.status } });
    await window(2, 8, 12);
    await window(1, 9, 10);
    await window(3, 9, 10);
    await replay("Series", trace, 6, { count: 2 });
  });
});

const recurring = { ...appointment, rrule: { freq: "DAILY" as const } };

for (const lost of [true, false]) {
  it(
    lost
      ? "refreshes a cancelled instance on retry after a lost DELETE"
      : "refreshes a known instance changed before the request",
    async () => {
      await run(async (app, { fake, options }) => {
        const { linkId, remoteId } = options.pin;

        const created = await app.api(writes, StoredEvent, "POST", {
          requestId: crypto.randomUUID(),
          linkId,
          event: recurring,
        });

        const suffix = "/" + encodeURIComponent(created.value.event.uid);
        const slot = { linkId, scope: "this" as const, recurrenceId: "2025-03-09T16:00:00Z" };

        const moved = await app.api(writes + suffix, StoredEvent, "PUT", {
          ...slot,
          version: created.version,
          event: appt("2025-03-09", 11),
        });

        const child = fake.snapshot(remoteId).find((item) => item.recurringEventId);

        if (!child) throw new Error("Missing exception");

        const remove = () =>
          app.request(
            writes + suffix + "?" + new URLSearchParams({ ...slot, version: moved.version }),
            "DELETE",
          );

        if (lost) {
          fake.loseNextWrite();
          expect((await remove()).status).toBe(502);
        } else {
          fake.putEvent(remoteId, { ...child, summary: "Provider winner" });
        }

        expect((await remove()).status).toBe(409);
        const latest = await app.api(base + "/events" + suffix, StoredEvent);
        expect(latest.version).not.toBe(moved.version);
        expect(latest.value.overrides).toMatchObject([
          lost ? { cancelled: true } : { patch: { title: "Provider winner" } },
        ]);
        expect(fake.committed).toHaveLength(lost ? 3 : 2);
      });
    },
  );
}

for (const problem of ["exrule", "unmapped"] as const) {
  it("protects a series with a previously imported " + problem + " exclusion", async () => {
    await run(async (app, { fake, options }) => {
      const { linkId, remoteId } = options.pin;
      const uid = "excluded@google.com";
      const recurrence = ["RRULE:FREQ=DAILY"];

      if (problem === "exrule") recurrence.push("EXRULE:FREQ=WEEKLY;BYDAY=SU");
      fake.putEvent(remoteId, {
        id: "excluded",
        iCalUID: uid,
        organizer: { self: true },
        recurrence,
        start: { dateTime: "2025-03-08T17:00:00Z", timeZone: zone },
        end: { dateTime: "2025-03-08T18:00:00Z", timeZone: zone },
      });

      if (problem === "unmapped")
        fake.putEvent(remoteId, {
          id: "missingstart",
          recurringEventId: "excluded",
          iCalUID: uid,
          originalStartTime: { dateTime: "2025-03-09T16:00:00Z" },
        });
      await app.api(base + "/refresh", StoredCalendar, "POST");
      const suffix = "/" + encodeURIComponent(uid);
      const { version } = await app.api(base + "/events" + suffix, StoredEvent);
      expect(
        (
          await app.request(writes + suffix, "PUT", {
            version,
            linkId,
            scope: "series",
            event: recurring,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await app.request(
            writes + suffix + "?" + new URLSearchParams({ version, linkId, scope: "series" }),
            "DELETE",
          )
        ).status,
      ).toBe(403);
      expect(fake.committed).toHaveLength(0);
    });
  });
}

it("clears nested time fields when switching a series to all-day and back", async () => {
  await run(async (app, { fake, options }) => {
    const { linkId, remoteId } = options.pin;

    const created = await app.api(writes, StoredEvent, "POST", {
      requestId: crypto.randomUUID(),
      linkId,
      event: recurring,
    });

    const url = writes + "/" + encodeURIComponent(created.value.event.uid);

    const remote = () =>
      fake.snapshot(remoteId).find((item) => item.iCalUID === created.value.event.uid);

    const dates = await app.api(url, StoredEvent, "PUT", {
      linkId,
      scope: "series",
      version: created.version,
      event: {
        title: "Away",
        start: DateValue.make({ value: "2025-03-08" }),
        end: DateValue.make({ value: "2025-03-09" }),
      },
    });

    expect(remote()?.start).toEqual({ date: "2025-03-08" });
    expect(remote()?.end).toEqual({ date: "2025-03-09" });
    await app.api(url, StoredEvent, "PUT", {
      linkId,
      scope: "series",
      version: dates.version,
      event: appointment,
    });
    expect(remote()?.start).toEqual({ dateTime: "2025-03-08T17:00:00Z", timeZone: zone });
    expect(remote()?.end).toEqual({ dateTime: "2025-03-08T18:00:00Z", timeZone: zone });
    expect(remote()?.recurrence).toEqual(["RRULE:FREQ=DAILY"]);
  });
});
