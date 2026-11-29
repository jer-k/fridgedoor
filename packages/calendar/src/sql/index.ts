import { Context, Effect, Equal, Layer, Match, PubSub, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, SqlError, Statement } from "effect/sql";
import { cancelOccurrence, editAll, editFollowing, editOccurrence } from "../edits.ts";
import type { EditedSeries } from "../edits.ts";
import { IcsError, parseForImport, serialize, validateIcsExtra } from "../ics.ts";
import {
  Calendar,
  Event,
  type Extra,
  OccurrenceLimitExceeded,
  Override,
  RecurrenceError,
  TimeZone,
} from "../model.ts";
import type { Occurrence } from "../model.ts";
import { MAX_OCCURRENCES, expand, validateSeriesTimes } from "../recurrence.ts";
import type { ExpandRange } from "../recurrence.ts";
import { compareStarts, recurrenceKey } from "../time.ts";
import { eventBounds, overrideBounds, validateRange } from "./bounds.ts";
import { calendarTables, migrateCalendar } from "./migrations.ts";
import type { CalendarSqlOptions } from "./migrations.ts";
import { NotFound, StaleWrite } from "./model.ts";
import type { SeriesEdit, SyncState, Versioned } from "./model.ts";

export { InvalidTablePrefix, calendarTables, migrateCalendar } from "./migrations.ts";

export { NotFound, StaleWrite, Version } from "./model.ts";

export type { CalendarSqlOptions, SeriesEdit, SyncState, Versioned };

interface DataRow {
  readonly data: string;
  readonly version: string;
}

interface SeriesRow extends DataRow {
  readonly calendar_id: string;
  readonly uid: string;
  readonly override_data: string | null;
}

const CalendarJson = Schema.fromJsonString(Calendar);

const readCalendar = Schema.decodeSync(CalendarJson);

const writeCalendar = Schema.encodeEffect(CalendarJson);

const EventJson = Schema.fromJsonString(Event);

const readEvent = Schema.decodeSync(EventJson);

const writeEvent = Schema.encodeEffect(EventJson);

const OverrideJson = Schema.fromJsonString(Override);

const readOverride = Schema.decodeSync(OverrideJson);

const writeOverride = Schema.encodeEffect(OverrideJson);

const newVersion = SecureRandom.uuidV4Unsafe;

const tryIcs = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (error) =>
      new IcsError({ message: error instanceof Error ? error.message : "Invalid iCalendar data" }),
  });

const validateExtra = (extra: Extra | undefined) => tryIcs(() => validateIcsExtra(extra));

function decodeCalendar(row: DataRow): Versioned<Calendar> {
  return { value: readCalendar(row.data), version: row.version };
}

function decodeSeries(rows: ReadonlyArray<SeriesRow>) {
  const result = new Map<string, Versioned<{ event: Event; overrides: Override[] }>>();

  for (const row of rows) {
    const key = JSON.stringify([row.calendar_id, row.uid]);
    let entry = result.get(key);

    if (entry === undefined) {
      entry = { value: { event: readEvent(row.data), overrides: [] }, version: row.version };
      result.set(key, entry);
    }

    if (row.override_data !== null) entry.value.overrides.push(readOverride(row.override_data));
  }

  return [...result.values()];
}

const makeStore = Effect.fn(function* (options: CalendarSqlOptions) {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const names = yield* calendarTables(options);
  const calendars = sql(names.calendars);
  const events = sql(names.events);
  const overrides = sql(names.overrides);
  const sync = sql(names.syncState);

  type Change = "ready" | "changed";

  const bus = yield* Effect.acquireRelease(PubSub.sliding<Change>(1), PubSub.shutdown);

  const changes = Stream.unwrap(
    Effect.map(PubSub.subscribe(bus), (subscription) =>
      Stream.concat(Stream.succeed<Change>("ready"), Stream.fromSubscription(subscription)),
    ),
  );

  const notifyChange = sql.afterCommit(PubSub.publish(bus, "changed").pipe(Effect.asVoid));

  const write = <A, E, R>(operation: Effect.Effect<A, E, R>) =>
    sql.withTransaction(Effect.tap(operation, () => notifyChange));

  const calendarById = (id: string) =>
    sql<DataRow>`SELECT data, version FROM ${calendars} WHERE id = ${id}`;

  const listCalendars = () =>
    sql<DataRow>`SELECT data, version FROM ${calendars} ORDER BY id`.pipe(
      Effect.map((rows) => rows.map(decodeCalendar)),
    );

  const getCalendar = Effect.fn(function* (id: string) {
    const [row] = yield* calendarById(id);

    if (row === undefined) return yield* new NotFound({ id });

    return decodeCalendar(row);
  });

  const createCalendar = Effect.fn(function* (value: Calendar) {
    const { id } = value;
    const data = yield* writeCalendar(value);
    yield* validateExtra(value.extra);
    const version = newVersion();

    const [row] = yield* sql`
      INSERT INTO ${calendars} (id, data, version) VALUES (${id}, ${data}, ${version})
      ON CONFLICT (id) DO NOTHING RETURNING id
    `;

    if (row === undefined) return yield* new StaleWrite({ id });

    return { value, version };
  }, write);

  const missingCalendarWrite = Effect.fn(function* (id: string) {
    const [row] = yield* calendarById(id);

    return yield* row === undefined ? new NotFound({ id }) : new StaleWrite({ id });
  });

  const updateCalendar = Effect.fn(function* (value: Calendar, expected: string) {
    const { id } = value;
    const data = yield* writeCalendar(value);
    yield* validateExtra(value.extra);
    const version = newVersion();

    const [row] = yield* sql`
      UPDATE ${calendars} SET data = ${data}, version = ${version}
      WHERE id = ${id} AND version = ${expected} RETURNING id
    `;

    if (row === undefined) return yield* missingCalendarWrite(id);

    return { value, version };
  }, write);

  const deleteCalendar = Effect.fn(function* (id: string, expected: string) {
    const [row] = yield* sql`
      DELETE FROM ${calendars} WHERE id = ${id} AND version = ${expected} RETURNING id
    `;

    if (row === undefined) return yield* missingCalendarWrite(id);
  }, write);

  /** Rotate the calendar version on child writes so an import or deletion using an older precondition conflicts even if another event was edited. */
  const touchCalendar = Effect.fn(function* (id: string, expected?: string) {
    const version = newVersion();

    const condition =
      expected === undefined ? sql`id = ${id}` : sql`id = ${id} AND version = ${expected}`;

    const [row] = yield* sql<DataRow>`
      UPDATE ${calendars} SET version = ${version} WHERE ${condition} RETURNING data, version
    `;

    if (row === undefined) return yield* missingCalendarWrite(id);

    return decodeCalendar(row);
  });

  const seriesRows = () => sql`
    SELECT e.calendar_id, e.uid, e.data, e.version, o.data AS override_data
    FROM ${events} e LEFT JOIN ${overrides} o ON o.calendar_id = e.calendar_id AND o.uid = e.uid
  `;

  /** Read calendar metadata, masters and overrides in one statement so ICS export sees a single snapshot during concurrent writes. */
  const calendarSeries = Effect.fn(function* (calendarId: string) {
    const rows = yield* sql<{
      readonly calendar_data: string;
      readonly calendar_id: string;
      readonly uid: string | null;
      readonly data: string | null;
      readonly version: string | null;
      readonly override_data: string | null;
    }>`
      SELECT c.data AS calendar_data, c.id AS calendar_id, e.uid, e.data, e.version, o.data AS override_data
      FROM ${calendars} c LEFT JOIN ${events} e ON e.calendar_id = c.id
      LEFT JOIN ${overrides} o ON o.calendar_id = e.calendar_id AND o.uid = e.uid
      WHERE c.id = ${calendarId} ORDER BY e.uid, o.recurrence_key
    `;

    const [first] = rows;

    if (first === undefined) return yield* new NotFound({ id: calendarId });

    const entries: SeriesRow[] = [];

    for (const { calendar_id, uid, data, version, override_data } of rows) {
      if (uid !== null && data !== null && version !== null) {
        entries.push({ calendar_id, uid, data, version, override_data });
      }
    }

    return yield* tryIcs(() => ({
      calendar: readCalendar(first.calendar_data),
      series: decodeSeries(entries),
    }));
  });

  const listEvents = (calendarId: string) =>
    calendarSeries(calendarId).pipe(Effect.map(({ series }) => series));

  const getEvent = Effect.fn(function* (calendarId: string, uid: string) {
    const rows = yield* sql<SeriesRow>`
      ${seriesRows()} WHERE e.calendar_id = ${calendarId} AND e.uid = ${uid} ORDER BY o.recurrence_key
    `;

    const [event] = decodeSeries(rows);

    if (event === undefined) return yield* new NotFound({ id: uid });

    return event;
  });

  const checkEventVersion = Effect.fn(function* (
    calendarId: string,
    uid: string,
    expected: string,
  ) {
    const current = yield* getEvent(calendarId, uid);

    if (current.version !== expected) return yield* new StaleWrite({ id: uid });

    return current;
  });

  const saveSeries = Effect.fn(function* (value: EditedSeries, replace: boolean, timeZone: string) {
    const { event, overrides: entries } = value;
    const { calendarId, uid } = event;
    const data = yield* writeEvent(event);
    yield* validateExtra(event.extra);
    yield* Effect.fromResult(validateSeriesTimes(event, entries, timeZone));
    const bounds = yield* overrideBounds(event, entries, timeZone);
    const { startBound, endBound } = yield* eventBounds(event);
    const version = newVersion();

    const conflict = replace
      ? sql`DO UPDATE SET data = excluded.data, version = excluded.version,
             start_bound = excluded.start_bound, end_bound = excluded.end_bound`
      : sql`DO NOTHING`;

    const [row] = yield* sql`
      INSERT INTO ${events} (calendar_id, uid, start_bound, end_bound, data, version)
      VALUES (${calendarId}, ${uid}, ${startBound}, ${endBound}, ${data}, ${version})
      ON CONFLICT (calendar_id, uid) ${conflict} RETURNING uid
    `;

    if (row === undefined) return yield* new StaleWrite({ id: uid });

    if (replace)
      yield* sql`DELETE FROM ${overrides} WHERE calendar_id = ${calendarId} AND uid = ${uid}`;

    const keys = new Set<string>();

    for (const entry of entries) {
      const key = recurrenceKey(entry.recurrenceId);

      if (keys.has(key))
        return yield* new RecurrenceError({ message: "Duplicate override recurrence key" });
      keys.add(key);
      const data = yield* writeOverride(entry);
      yield* validateExtra(entry.patch?.extra);
      const bound = bounds.get(key);
      yield* sql`
        INSERT INTO ${overrides} (calendar_id, uid, recurrence_key, start_bound, end_bound, data)
        VALUES (${calendarId}, ${uid}, ${key}, ${bound?.startBound ?? null}, ${bound?.endBound ?? null}, ${data})
      `;
    }

    return { value, version };
  });

  const createEvent = Effect.fn(function* (value: EditedSeries) {
    const { value: calendar } = yield* touchCalendar(value.event.calendarId);

    return yield* saveSeries(value, false, calendar.timeZone);
  }, write);

  const updateEvent = Effect.fn(function* (value: EditedSeries, expected: string) {
    const { calendarId, uid } = value.event;
    const { value: calendar } = yield* touchCalendar(calendarId);
    yield* checkEventVersion(calendarId, uid, expected);

    return yield* saveSeries(value, true, calendar.timeZone);
  }, write);

  const deleteEvent = Effect.fn(function* (calendarId: string, uid: string, expected: string) {
    yield* touchCalendar(calendarId);
    yield* checkEventVersion(calendarId, uid, expected);
    yield* sql`DELETE FROM ${events} WHERE calendar_id = ${calendarId} AND uid = ${uid}`;
  }, write);

  const editSeries = Effect.fn(function* (
    calendarId: string,
    uid: string,
    expected: string,
    timeZone: string,
    edit: SeriesEdit,
  ) {
    if (!Schema.is(TimeZone)(timeZone))
      return yield* new RecurrenceError({ message: "Invalid time zone" });

    yield* touchCalendar(calendarId);

    const {
      value: { event, overrides },
    } = yield* checkEventVersion(calendarId, uid, expected);

    if (edit.scope === "following") {
      const { newUid } = edit;

      const result = yield* Effect.fromResult(
        editFollowing(
          event,
          overrides,
          edit.recurrenceId,
          edit.patch,
          newUid === undefined ? { timeZone } : { timeZone, newUid },
        ),
      );

      if (result.original === undefined)
        return [yield* saveSeries(result.following, true, timeZone)];

      return [
        yield* saveSeries(result.original, true, timeZone),
        yield* saveSeries(result.following, false, timeZone),
      ];
    }

    const result = yield* Effect.fromResult(
      Match.value(edit).pipe(
        Match.discriminatorsExhaustive("scope")({
          this: ({ recurrenceId, patch }) =>
            editOccurrence(event, overrides, recurrenceId, patch, { timeZone }),
          cancel: ({ recurrenceId }) =>
            cancelOccurrence(event, overrides, recurrenceId, { timeZone }),
          all: ({ patch }) => editAll(event, overrides, patch, { timeZone }),
        }),
      ),
    );

    return [yield* saveSeries(result, true, timeZone)];
  }, write);

  /** Use one bound JSON value to keep large caller-supplied ID lists below either SQL dialect's parameter limit. */
  const selectCalendarIds = (ids: ReadonlyArray<string>) => {
    const json = JSON.stringify(ids);

    return sql.onDialectOrElse({
      pg: () => sql`SELECT json_array_elements_text(${json}::json) AS id`,
      orElse: () => sql`SELECT value AS id FROM json_each(${json})`,
    });
  };

  /** Load every override for each candidate series so expansion can suppress an original slot even when its override moved outside the window. */
  const occurrences = Effect.fn(function* (
    input: ExpandRange,
    calendarScope?: ReadonlyArray<string> | Statement.Fragment,
  ) {
    const range = yield* validateRange(input);

    if (range.from.equals(range.to)) return [];

    const scope = Statement.isFragment(calendarScope)
      ? calendarScope
      : calendarScope === undefined
        ? undefined
        : selectCalendarIds(calendarScope);

    const selected = scope === undefined ? sql`` : sql`selected_calendars AS (${scope}),`;

    const filter =
      scope === undefined ? sql`1 = 1` : sql`calendar_id IN (SELECT id FROM selected_calendars)`;

    const from = range.from.epochMilliseconds;
    const to = range.to.epochMilliseconds;

    const rows = yield* sql<SeriesRow>`
      WITH ${selected} candidates AS (
        SELECT calendar_id, uid FROM ${events}
        WHERE ${filter} AND start_bound <= ${to} AND (end_bound IS NULL OR end_bound >= ${from})
        UNION
        SELECT calendar_id, uid FROM ${overrides}
        WHERE ${filter} AND start_bound <= ${to} AND end_bound >= ${from}
      )
      ${seriesRows()}
      JOIN candidates c ON c.calendar_id = e.calendar_id AND c.uid = e.uid
      ORDER BY e.calendar_id, e.uid, o.recurrence_key
    `;

    const all: Occurrence[] = [];
    const limit = Math.min(range.limit, MAX_OCCURRENCES);

    for (const { value } of decodeSeries(rows)) {
      const found = yield* Effect.fromResult(expand(value.event, value.overrides, range));

      if (all.length + found.length > limit) return yield* new OccurrenceLimitExceeded({ limit });

      for (const occurrence of found) all.push(occurrence);
    }

    return all.sort(
      (a, b) =>
        compareStarts(a.start, b.start, range.timeZone) ||
        a.event.calendarId.localeCompare(b.event.calendarId) ||
        a.id.localeCompare(b.id),
    );
  });

  const readImport = Effect.fn(function* (
    text: string,
    omitExtraValue?: (value: string) => boolean,
  ) {
    const document = yield* Effect.flatMap(
      tryIcs(() => parseForImport(text, omitExtraValue)),
      Effect.fromResult,
    );

    const [source] = document.calendars;

    if (source === undefined || document.calendars.length !== 1) {
      return yield* new RecurrenceError({ message: "Import requires one VCALENDAR" });
    }

    return { ...document, source };
  });

  const importedSeries = Effect.fn(function* (
    calendarId: string,
    document: Effect.Success<ReturnType<typeof readImport>>,
    previous: (uid: string) => Effect.Effect<EditedSeries | undefined, SqlError.SqlError>,
  ) {
    const masters = new Map(document.events.map((event) => [event.uid, event]));
    const detached = Map.groupBy(document.detached, ({ entry }) => entry.uid);
    const overridesByUid = Map.groupBy(document.overrides, ({ uid }) => uid);
    const result = new Map<string, EditedSeries>();

    for (const uid of new Set([...masters.keys(), ...detached.keys()])) {
      const current = yield* previous(uid);
      const orphans = detached.get(uid) ?? [];
      const old = current?.event;

      const previousMaster = old?.extra?.properties?.some(([name]) => name === "recurrence-id")
        ? undefined
        : old;

      const master = masters.get(uid) ?? previousMaster;

      if (master === undefined) {
        const [orphan, duplicate] = orphans;

        if (orphan === undefined || duplicate !== undefined) {
          return yield* new RecurrenceError({
            message: "Duplicate standalone event UID in import",
          });
        }

        result.set(uid, { event: { ...orphan.standalone, calendarId }, overrides: [] });
        continue;
      }

      const merged = new Map<string, Override>();

      for (const entry of current?.overrides ?? []) {
        merged.set(recurrenceKey(entry.recurrenceId), entry);
      }

      for (const { override } of overridesByUid.get(uid) ?? []) {
        merged.set(recurrenceKey(override.recurrenceId), override);
      }

      for (const {
        entry: { override },
      } of orphans) {
        merged.set(recurrenceKey(override.recurrenceId), override);
      }

      result.set(uid, { event: { ...master, calendarId }, overrides: [...merged.values()] });
    }

    return result;
  });

  const saveCalendarExtra = Effect.fn(function* (
    { extra: _previous, ...calendar }: Calendar,
    extra: Extra | undefined,
  ) {
    const data = yield* writeCalendar(extra === undefined ? calendar : { ...calendar, extra });

    yield* validateExtra(extra);
    yield* sql`UPDATE ${calendars} SET data = ${data} WHERE id = ${calendar.id}`;
  });

  /** Preserve calendar metadata on detached-only imports because these feeds can contain just one occurrence change. */
  const importIcs = Effect.fn(function* (calendarId: string, expected: string, text: string) {
    const document = yield* readImport(text);
    const calendar = yield* touchCalendar(calendarId, expected);
    const { source, events, detached } = document;

    if (source.extra !== undefined && (events.length > 0 || detached.length === 0)) {
      yield* saveCalendarExtra(calendar.value, source.extra);
    }

    const series = yield* importedSeries(calendarId, document, (uid) =>
      getEvent(calendarId, uid).pipe(
        Effect.map(({ value }) => value),
        Effect.catchTag("NotFound", () => Effect.succeed(undefined)),
      ),
    );

    for (const value of series.values()) {
      yield* saveSeries(value, true, calendar.value.timeZone);
    }

    return { imported: series.size, version: calendar.version };
  }, write);

  const exportIcs = Effect.fn(function* (calendarId: string) {
    const { calendar, series } = yield* calendarSeries(calendarId);

    return yield* tryIcs(() =>
      serialize({
        calendars: [calendar],
        events: series.map(({ value }) => value.event),
        overrides: series.flatMap(({ value }) =>
          value.overrides.map((override) => ({ calendarId, uid: value.event.uid, override })),
        ),
      }),
    );
  });

  const getSyncState = Effect.fn(function* (calendarId: string) {
    yield* getCalendar(calendarId);

    const [row] = yield* sql<{
      readonly cursor: string | null;
      readonly etag: string | null;
      readonly last_sync_at: string | null;
      readonly effective_url: string | null;
      readonly last_modified: string | null;
      readonly last_error: string | null;
      readonly failure_count: number;
      readonly version: string;
    }>`SELECT cursor, etag, last_sync_at, last_modified, effective_url, last_error, failure_count, version
       FROM ${sync} WHERE calendar_id = ${calendarId}`;

    if (row === undefined) return null;

    return {
      value: {
        cursor: row.cursor,
        etag: row.etag,
        lastSyncAt: row.last_sync_at,
        lastModified: row.last_modified,
        effectiveUrl: row.effective_url,
        lastError: row.last_error,
        failureCount: row.failure_count,
      },
      version: row.version,
    };
  });

  const saveSyncState = Effect.fn(function* (
    calendarId: string,
    state: SyncState,
    expected: string | null,
  ) {
    const version = newVersion();

    const {
      cursor,
      etag,
      lastSyncAt,
      lastModified = null,
      effectiveUrl = null,
      lastError = null,
      failureCount = 0,
    } = state;

    const rows =
      expected === null
        ? yield* sql`
        INSERT INTO ${sync} (calendar_id, cursor, etag, last_sync_at, last_modified, effective_url, last_error, failure_count, version)
        VALUES (${calendarId}, ${cursor}, ${etag}, ${lastSyncAt}, ${lastModified}, ${effectiveUrl}, ${lastError}, ${failureCount}, ${version})
        ON CONFLICT (calendar_id) DO NOTHING RETURNING calendar_id
      `
        : yield* sql`
        UPDATE ${sync} SET cursor = ${cursor}, etag = ${etag}, last_sync_at = ${lastSyncAt},
          last_modified = ${lastModified}, effective_url = ${effectiveUrl}, last_error = ${lastError}, failure_count = ${failureCount}, version = ${version}
        WHERE calendar_id = ${calendarId} AND version = ${expected} RETURNING calendar_id
      `;

    if (rows.length === 0) return yield* new StaleWrite({ id: calendarId });

    return {
      value: { cursor, etag, lastSyncAt, lastModified, effectiveUrl, lastError, failureCount },
      version,
    };
  });

  const putSyncState = Effect.fn(function* (
    calendarId: string,
    value: SyncState,
    expected: string | null,
  ) {
    yield* touchCalendar(calendarId);

    return yield* saveSyncState(calendarId, value, expected);
  }, write);

  const sameSeries = (current: EditedSeries, next: EditedSeries) =>
    Equal.equals(current.event, next.event) &&
    Equal.equals(
      new Map(current.overrides.map((entry) => [recurrenceKey(entry.recurrenceId), entry])),
      new Map(next.overrides.map((entry) => [recurrenceKey(entry.recurrenceId), entry])),
    );

  /** Commit feed bookkeeping and an optional authoritative snapshot under the calendar and state preconditions. */
  const applyIcsFeed = Effect.fn(function* (
    calendarId: string,
    expectedCalendar: string,
    expectedState: string | null,
    state: SyncState,
    text?: string,
    omitExtraValue?: (value: string) => boolean,
  ) {
    const document = text === undefined ? undefined : yield* readImport(text, omitExtraValue);
    const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` });

    return yield* sql.withTransaction(
      Effect.gen(function* () {
        const [row] = yield* sql<DataRow>`
        SELECT data, version FROM ${calendars} WHERE id = ${calendarId} ${lock}
      `;

        if (row === undefined) return yield* new NotFound({ id: calendarId });

        if (row.version !== expectedCalendar) return yield* new StaleWrite({ id: calendarId });

        const stored = yield* saveSyncState(calendarId, state, expectedState);

        if (document === undefined) return { changed: false, state: stored.value };

        const { calendar, series } = yield* calendarSeries(calendarId);
        const current = new Map(series.map(({ value }) => [value.event.uid, value]));
        const next = yield* importedSeries(calendarId, document, () => Effect.succeed(undefined));
        const extraChanged = !Equal.equals(calendar.extra, document.source.extra);
        let changed = extraChanged;

        for (const [uid, value] of next) {
          const prior = current.get(uid);
          current.delete(uid);

          if (prior !== undefined && sameSeries(prior, value)) continue;

          yield* saveSeries(value, prior !== undefined, calendar.timeZone);
          changed = true;
        }

        for (const uid of current.keys()) {
          yield* sql`DELETE FROM ${events} WHERE calendar_id = ${calendarId} AND uid = ${uid}`;
          changed = true;
        }

        if (extraChanged) yield* saveCalendarExtra(calendar, document.source.extra);

        if (changed) {
          yield* touchCalendar(calendarId, expectedCalendar);
          yield* notifyChange;
        }

        return { changed, state: stored.value };
      }),
    );
  });

  return {
    listCalendars,
    getCalendar,
    createCalendar,
    updateCalendar,
    deleteCalendar,
    listEvents,
    getEvent,
    createEvent,
    updateEvent,
    deleteEvent,
    editSeries,
    occurrences,
    importIcs,
    exportIcs,
    getSyncState,
    putSyncState,
    applyIcsFeed,
    changes,
    notifyChange,
  };
});

/** Persist calendar masters, overrides and provider state through SqlClient. Version tokens protect conditional writes, and change notifications are local to the process. */
export class CalendarStore extends Context.Service<
  CalendarStore,
  Effect.Success<ReturnType<typeof makeStore>>
>()("@fridgedoor/calendar/sql/CalendarStore") {
  /**
   * Build the store with a supplied SqlClient and an already migrated namespace.
   * An invalid prefix fails with InvalidTablePrefix.
   *
   * @example
   * import { CalendarStore, migrateCalendar } from "@fridgedoor/calendar/sql";
   * import { Layer } from "effect";
   *
   * const options = { tablePrefix: "household_" };
   * const store = CalendarStore.layer(options).pipe(
   *   Layer.provide(Layer.effectDiscard(migrateCalendar(options))),
   * );
   */
  static layer(options: CalendarSqlOptions = {}) {
    return Layer.effect(CalendarStore, makeStore(options));
  }

  /** Apply pending migrations for the namespace before opening the store. */
  static layerMigrated(options: CalendarSqlOptions = {}) {
    return CalendarStore.layer(options).pipe(
      Layer.provide(Layer.effectDiscard(migrateCalendar(options))),
    );
  }
}
