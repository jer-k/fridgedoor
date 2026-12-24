import { Effect, Schema } from "effect";
import { HttpClientRequest as Request } from "effect/http";
import { googleCalendarApiUrl } from "../../packages/calendar/src/google.ts";
import {
  DateValue,
  ZonedValue,
  Occurrence,
  recurrenceKey,
} from "../../packages/calendar/src/model-entry.ts";
import { StoredEvent } from "../../packages/domain/src/calendar.ts";
import {
  googleProbe,
  type trialApp,
  type TrialOptions,
  type Destination,
} from "../../apps/server/test/calendar-verification/google-trial.ts";
import type { AgendaInput } from "./run.ts";
import type { Pin } from "./config.ts";

const time = Schema.Struct({
  date: Schema.optionalKey(Schema.String),
  dateTime: Schema.optionalKey(Schema.String),
  timeZone: Schema.optionalKey(Schema.String),
});

const item = Schema.Struct({
  id: Schema.String,
  etag: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.String),
  iCalUID: Schema.optionalKey(Schema.String),
  summary: Schema.optionalKey(Schema.String),
  start: Schema.optionalKey(time),
  end: Schema.optionalKey(time),
  originalStartTime: Schema.optionalKey(time),
  recurringEventId: Schema.optionalKey(Schema.String),
  recurrence: Schema.optionalKey(Schema.Array(Schema.String)),
  organizer: Schema.optionalKey(Schema.Struct({ self: Schema.Boolean })),
  attendees: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  attendeesOmitted: Schema.optionalKey(Schema.Boolean),
  eventType: Schema.optionalKey(Schema.String),
  locked: Schema.optionalKey(Schema.Boolean),
  description: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  extendedProperties: Schema.optionalKey(
    Schema.Struct({ private: Schema.Struct({ fdTrial: Schema.String }) }),
  ),
});

const page = Schema.Struct({
  items: Schema.Array(item),
  nextPageToken: Schema.optionalKey(Schema.Never),
});

const zone = "America/Los_Angeles";

const rule = "RRULE:FREQ=DAILY;COUNT=3";

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Series trial not confirmed");
}

function stamp(t: typeof time.Type | undefined) {
  check(t && !!t.date !== !!t.dateTime);

  return t.date ?? Temporal.Instant.from(t.dateTime ?? "").toString();
}

interface Inputs {
  readonly options: TrialOptions;
  readonly pin: Destination & Pick<Pin, "occurrence">;
  readonly app: ReturnType<typeof trialApp>;
  readonly kind: "timed" | "all-day";
  readonly requestId: string;
  readonly arm: () => Promise<void>;
  readonly guard: () => Promise<void>;
  readonly refresh: () => Promise<void>;
  readonly observe: (id: string, event: AgendaInput["occurrence"], date: string) => Promise<void>;
  readonly step: (stage: string) => void;
}

/** Three fixed past dates, one generated master, no arbitrary provider URL, ID or payload. */
export async function seriesTrial({
  options,
  pin,
  app,
  kind,
  requestId,
  arm,
  guard,
  refresh,
  step,
  observe,
}: Inputs) {
  check(pin.occurrence.timeZone === zone);
  const id = "fd" + requestId.replaceAll("-", "");
  const base = googleCalendarApiUrl + "/calendars/" + encodeURIComponent(pin.remoteId) + "/events";
  const url = base + "/" + id;
  const local = "/api/calendars/" + encodeURIComponent(pin.calendarId);
  const allDay = kind === "all-day";
  const label = "FD series " + requestId.slice(0, 8);
  const details = { description: "Disposable " + requestId, location: "Trial" };

  const range = new URLSearchParams({
    calendars: pin.calendarId,
    timeZone: zone,
    from: "2025-03-08T08:00:00Z",
    to: "2025-03-13T07:00:00Z",
  });

  const list = () => app.api("/api/occurrences?" + range, Schema.Array(Occurrence));
  const rows = async () => (await list()).filter((row) => row.uid !== pin.occurrence.uid);

  const day = (index: number) =>
    Temporal.PlainDate.from("2025-03-08").add({ days: index }).toString();

  const when = (index: number, hour: string) =>
    allDay
      ? DateValue.make({ value: day(index) })
      : ZonedValue.make({ value: day(index) + "T" + hour + ":00", timeZone: zone });

  const slot = (index: number) => ({
    start: when(index, "09:00"),
    end: when(index + (allDay ? 1 : 0), "10:00"),
  });

  const key = (value: ReturnType<typeof when>) => recurrenceKey(value).split(/:(.*)/u)[1] ?? "";

  const wire = (value: ReturnType<typeof when>) =>
    allDay ? { date: value.value } : { dateTime: key(value), timeZone: zone };

  const seed = slot(0);
  const target = key(slot(1).start);

  const read = <A>(request: Request.HttpClientRequest, schema: Schema.Decoder<A>) =>
    googleProbe(options, pin, request, (response) =>
      Effect.gen(function* () {
        check(response.status === 200);

        return yield* Schema.decodeEffect(schema)(yield* response.json);
      }),
    );

  const absent = (allowTombstone: boolean) =>
    googleProbe(options, pin, Request.get(url), (res) =>
      Effect.gen(function* () {
        if (res.status === 404 || (allowTombstone && res.status === 410)) return true;
        check(res.status === 200);
        const row = yield* Schema.decodeUnknownEffect(item)(yield* res.json);

        return allowTombstone && row.status === "cancelled" && row.id === id;
      }),
    );

  check((await rows()).length === 0 && (await absent(false)));
  await guard();

  await arm();

  const posted = await read(
    Request.bodyJsonUnsafe(Request.post(base), {
      id,
      summary: label,
      ...details,
      start: wire(seed.start),
      end: wire(seed.end),
      recurrence: [rule],
      extendedProperties: { private: { fdTrial: requestId } },
    }),
    item,
  );

  const uid = posted.iCalUID;
  check(posted.id === id && uid && uid !== pin.occurrence.uid);
  const eventPath = local + "/events/" + encodeURIComponent(uid);
  const endpoint = local + "/google-events/" + encodeURIComponent(uid);
  const stored = () => app.api(eventPath, StoredEvent);
  const { linkId } = pin;
  const identity = new Map<string, string>();

  function validate(event: typeof item.Type, title: string, expected: ReturnType<typeof slot>) {
    check(
      event.status !== "cancelled" &&
        event.iCalUID === uid &&
        event.organizer?.self &&
        !event.attendees?.length &&
        !event.attendeesOmitted &&
        !event.locked &&
        (!event.eventType || event.eventType === "default") &&
        event.summary === title &&
        event.description === details.description &&
        event.location === details.location &&
        stamp(event.start) === key(expected.start) &&
        stamp(event.end) === key(expected.end) &&
        event.etag &&
        /^"[^"\r\n]+"$/u.test(event.etag),
    );

    return event.etag;
  }

  async function verify(title: string, changed: ReturnType<typeof slot> | null = slot(1)) {
    const master = await read(Request.get(url), item);
    check(
      master.id === id &&
        master.extendedProperties?.private.fdTrial === requestId &&
        !master.recurringEventId &&
        master.recurrence?.length === 1 &&
        master.recurrence[0] === rule,
    );
    const tag = validate(master, title, seed);
    const remote = await read(Request.get(url + "/instances?showDeleted=true&maxResults=4"), page);
    check(remote.items.length === 3 && new Set(remote.items.map((r) => r.id)).size === 3);
    const localRows = await rows();
    check(localRows.length === (changed ? 3 : 2));

    for (const i of [0, 1, 2]) {
      const start = key(slot(i).start);
      const matches = remote.items.filter((r) => stamp(r.originalStartTime) === start);
      const [instance] = matches;
      check(
        matches.length === 1 && instance && instance.id !== id && instance.recurringEventId === id,
      );
      check(!identity.has(start) || identity.get(start) === instance.id);
      identity.set(start, instance.id);
      const expected = i === 1 ? changed : slot(i);

      const hits = localRows.filter(
        (r) => recurrenceKey(r.recurrenceId) === recurrenceKey(slot(i).start),
      );

      if (!expected) {
        check(instance.status === "cancelled" && !hits.length);
        continue;
      }

      validate(instance, title, expected);
      const [row] = hits;
      check(
        hits.length === 1 &&
          row &&
          row.uid === uid &&
          row.event.calendarId === pin.calendarId &&
          row.event.title === title &&
          recurrenceKey(row.start) === recurrenceKey(expected.start) &&
          recurrenceKey(row.end) === recurrenceKey(expected.end),
      );
    }

    return {
      tag,
      children: remote.items
        .map((row) => JSON.stringify([row.id, row.etag]))
        .sort()
        .join(","),
    };
  }

  await refresh();
  const first = await verify(label);
  const before = await stored();
  step("series-edit");
  await guard();
  const title = label + " revised";

  const edit = {
    linkId,
    scope: "series" as const,
    version: before.version,
    event: { title, ...details, ...seed },
  };

  const updated = await app.api(endpoint, StoredEvent, "PUT", edit);
  check(updated.version !== before.version && (await verify(title)).tag !== first.tag);
  step("stale");
  await guard();
  const remoteTitle = label + " peer";
  const { tag } = await verify(title);

  const peer = await read(
    Request.bodyJsonUnsafe(Request.setHeader(Request.patch(url), "If-Match", tag), {
      summary: remoteTitle,
    }),
    item,
  );

  check(peer.id === id && peer.etag !== tag);
  await guard();
  check((await app.request(endpoint, "PUT", { ...edit, version: updated.version })).status === 409);
  await refresh();
  check((await verify(remoteTitle)).tag === peer.etag);

  const hit = (await rows()).find(
    (row) => row.uid === uid && recurrenceKey(row.start) === recurrenceKey(slot(1).start),
  );

  check(hit);
  await observe(
    hit.id,
    {
      uid,
      title: remoteTitle,
      ...(allDay ? { startDate: day(1) } : { startInstant: target }),
      timeZone: zone,
    },
    day(1),
  );

  const one = { linkId, scope: "this" as const, recurrenceId: target };
  let version = (await stored()).version;
  let current = slot(1);

  for (const resize of [false, true]) {
    step(resize ? "resize-instance" : "move-instance");
    await guard();
    current = {
      start: when(allDay ? 3 : 0, "23:30"),
      end: when(allDay ? (resize ? 5 : 4) : 1, resize ? "01:00" : "00:30"),
    };

    const saved = await app.api(endpoint, StoredEvent, "PUT", {
      ...one,
      version,
      event: { title: remoteTitle, ...details, ...current },
    });

    check(saved.version !== version);
    version = saved.version;
    await verify(remoteTitle, current);
  }

  step("cancel-instance");
  await guard();
  check(
    (await app.request(endpoint + "?" + new URLSearchParams({ ...one, version }), "DELETE"))
      .status === 204,
  );
  await refresh();
  const final = await verify(remoteTitle, null);
  step("cleanup-series");
  await guard();
  const reviewed = await verify(remoteTitle, null);
  check(reviewed.tag === final.tag && reviewed.children === final.children);
  await googleProbe(
    options,
    pin,
    Request.setHeader(Request.delete(url), "If-Match", final.tag),
    (response) => Effect.sync(() => check(response.status === 204)),
  );
  await refresh();
  check(
    (await absent(true)) &&
      (await rows()).length === 0 &&
      (await app.request(eventPath)).status === 404,
  );
}
