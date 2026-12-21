import { Context, Effect, Equal, Layer, Match, Predicate, PubSub, Schema, Stream } from "effect";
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
import { NotFound, RemoteEntry, StaleWrite } from "./model.ts";
import type {
  RemoteChanges,
  RemoteItem,
  RemotePlacement,
  SeriesEdit,
  SyncState,
  Versioned,
} from "./model.ts";

export { InvalidTablePrefix, calendarTables, migrateCalendar } from "./migrations.ts";

export {
  NotFound,
  RemoteEntry,
  RemoteInstance,
  RemoteMaster,
  StaleWrite,
  Version,
} from "./model.ts";

export type {
  CalendarSqlOptions,
  RemoteChanges,
  RemoteItem,
  RemotePlacement,
  SeriesEdit,
  SyncState,
  Versioned,
};

/** Store configuration with an optional transactional hook for deleting dependent data. An omitted UID means the entire calendar was deleted. */
export interface CalendarStoreOptions extends CalendarSqlOptions {
  readonly onDelete?: (
    sql: SqlClient.SqlClient,
    calendarId: string,
    uid?: string,
  ) => Effect.Effect<void, SqlError.SqlError>;
}

interface DataRow {
  readonly data: string;
  readonly version: string;
}

interface SeriesKey {
  readonly calendar_id: string;
  readonly uid: string;
}

type SeriesRow =
  | (DataRow & SeriesKey & { readonly kind: "event" })
  | (SeriesKey & { readonly kind: "override"; readonly data: string });

type CalendarSeriesRow = SeriesRow | { readonly kind: "calendar"; readonly data: string };

const CalendarJson = Schema.fromJsonString(Calendar);

const readCalendar = Schema.decodeSync(CalendarJson);

const writeCalendar = Schema.encodeEffect(CalendarJson);

const EventJson = Schema.fromJsonString(Event);

const readEvent = Schema.decodeSync(EventJson);

const writeEvent = Schema.encodeEffect(EventJson);

const OverrideJson = Schema.fromJsonString(Override);

const readOverride = Schema.decodeSync(OverrideJson);

const writeOverride = Schema.encodeEffect(OverrideJson);

const RemoteEntryJson = Schema.fromJsonString(RemoteEntry);

const readRemoteEntry = Schema.decodeSync(RemoteEntryJson);

const writeRemoteEntry = Schema.encodeEffect(RemoteEntryJson);

interface RemoteRow {
  readonly remote_id: string;
  readonly series_id: string;
  readonly uid: string | null;
  readonly recurrence_key: string | null;
  readonly etag: string | null;
  readonly data: string;
}

const newVersion = SecureRandom.uuidV4Unsafe;

const noneSkipped: ReadonlyArray<string> = [];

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

/** Masters precede their overrides in the SQL order. An override joins only the master just before it with the same calendar and UID. */
function decodeSeries(rows: ReadonlyArray<CalendarSeriesRow>) {
  const result: Array<Versioned<{ event: Event; overrides: Override[] }>> = [];
  let master: SeriesKey | undefined;

  for (const row of rows) {
    if (row.kind === "event") {
      master = row;
      result.push({ value: { event: readEvent(row.data), overrides: [] }, version: row.version });
    } else if (
      row.kind === "override" &&
      master?.calendar_id === row.calendar_id &&
      master.uid === row.uid
    ) {
      result.at(-1)?.value.overrides.push(readOverride(row.data));
    }
  }

  return result;
}

/** Use one bound JSON value to keep large caller-supplied ID lists below either SQL dialect's parameter limit. */
export function selectIds(sql: SqlClient.SqlClient, ids: ReadonlyArray<string>) {
  const json = JSON.stringify(ids);

  return sql.onDialectOrElse({
    pg: () => sql`SELECT json_array_elements_text(${json}::json) AS id`,
    orElse: () => sql`SELECT value AS id FROM json_each(${json})`,
  });
}

const makeStore = Effect.fn(function* (options: CalendarStoreOptions) {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const names = yield* calendarTables(options);
  const calendars = sql(names.calendars);
  const events = sql(names.events);
  const overrides = sql(names.overrides);
  const sync = sql(names.syncState);
  const remote = sql(names.remoteEvents);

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

    yield* options.onDelete?.(sql, id) ?? Effect.void;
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

  const seriesRows = (scope: Statement.Fragment) => sql`
    SELECT 'event' AS kind, calendar_id, uid, NULL AS recurrence_key, data, version
    FROM ${events} WHERE ${scope}
    UNION ALL
    SELECT 'override', calendar_id, uid, recurrence_key, data, NULL
    FROM ${overrides} WHERE ${scope}
  `;

  const seriesOrder = sql`ORDER BY calendar_id, uid NULLS FIRST, recurrence_key NULLS FIRST`;

  const readSeries = (scope: Statement.Fragment) =>
    sql<SeriesRow>`${seriesRows(scope)} ${seriesOrder}`;

  /** Read one row per calendar, master and override in a single statement so ICS export sees one snapshot during concurrent writes. */
  const calendarSeries = Effect.fn(function* (calendarId: string) {
    const rows = yield* sql<CalendarSeriesRow>`
      SELECT 'calendar' AS kind, id AS calendar_id, NULL AS uid, NULL AS recurrence_key, data, NULL AS version
      FROM ${calendars} WHERE id = ${calendarId}
      UNION ALL
      ${seriesRows(sql`calendar_id = ${calendarId}`)}
      ${seriesOrder}
    `;

    const [first] = rows;

    if (first?.kind !== "calendar") return yield* new NotFound({ id: calendarId });

    return yield* tryIcs(() => ({
      calendar: readCalendar(first.data),
      series: decodeSeries(rows),
    }));
  });

  const listEvents = (calendarId: string) =>
    calendarSeries(calendarId).pipe(Effect.map(({ series }) => series));

  const findEvent = (calendarId: string, uid: string) =>
    readSeries(sql`calendar_id = ${calendarId} AND uid = ${uid}`).pipe(
      Effect.map((rows) => decodeSeries(rows)[0]),
    );

  const getEvent = Effect.fn(function* (calendarId: string, uid: string) {
    const event = yield* findEvent(calendarId, uid);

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

  const deleteSeries = Effect.fn(function* (calendarId: string, uid: string) {
    yield* sql`DELETE FROM ${events} WHERE calendar_id = ${calendarId} AND uid = ${uid}`;
    yield* options.onDelete?.(sql, calendarId, uid) ?? Effect.void;
  });

  const deleteEvent = Effect.fn(function* (calendarId: string, uid: string, expected: string) {
    yield* touchCalendar(calendarId);
    yield* checkEventVersion(calendarId, uid, expected);
    yield* deleteSeries(calendarId, uid);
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

  /** Load every override for each candidate series. Optional scopes select calendars by id and series by (calendar_id, uid). */
  const occurrences = Effect.fn(function* (
    input: ExpandRange,
    calendarScope?: ReadonlyArray<string> | Statement.Fragment,
    seriesScope?: Statement.Fragment,
  ) {
    const range = yield* validateRange(input);

    if (range.from.equals(range.to)) return [];

    const scope = Statement.isFragment(calendarScope)
      ? calendarScope
      : calendarScope === undefined
        ? undefined
        : selectIds(sql, calendarScope);

    const selected = scope === undefined ? sql`` : sql`selected_calendars AS (${scope}),`;

    const filter =
      scope === undefined ? sql`1 = 1` : sql`calendar_id IN (SELECT id FROM selected_calendars)`;

    const seriesFilter =
      seriesScope === undefined ? sql`` : sql`AND (calendar_id, uid) IN (${seriesScope})`;

    const from = range.from.epochMilliseconds;
    const to = range.to.epochMilliseconds;

    const rows = yield* sql<SeriesRow>`
      WITH ${selected} candidates AS (
        SELECT calendar_id, uid FROM ${events}
        WHERE ${filter} ${seriesFilter} AND start_bound <= ${to} AND (end_bound IS NULL OR end_bound >= ${from})
        UNION
        SELECT calendar_id, uid FROM ${overrides}
        WHERE ${filter} ${seriesFilter} AND start_bound <= ${to} AND end_bound >= ${from}
      )
      ${seriesRows(sql`(calendar_id, uid) IN (SELECT calendar_id, uid FROM candidates)`)}
      ${seriesOrder}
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
        const [row] = yield* sql<Pick<DataRow, "version">>`
        SELECT version FROM ${calendars} WHERE id = ${calendarId} ${lock}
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
          yield* deleteSeries(calendarId, uid);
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

  /** Run every check that saveSeries performs before writing, so a rejected provider series can be skipped without a partial write. */
  const acceptsSeries = (value: EditedSeries, timeZone: string) =>
    Effect.gen(function* () {
      yield* writeEvent(value.event);
      yield* validateExtra(value.event.extra);
      yield* Effect.fromResult(validateSeriesTimes(value.event, value.overrides, timeZone));
      yield* overrideBounds(value.event, value.overrides, timeZone);
      yield* eventBounds(value.event);

      for (const entry of value.overrides) {
        yield* writeOverride(entry);
        yield* validateExtra(entry.patch?.extra);
      }

      return true;
    }).pipe(Effect.catch(() => Effect.succeed(false)));

  const listRemoteItems = Effect.fn(function* (calendarId: string) {
    yield* getCalendar(calendarId);

    const rows = yield* sql<Omit<RemoteRow, "data">>`
      SELECT remote_id, series_id, uid, recurrence_key, etag FROM ${remote}
      WHERE calendar_id = ${calendarId} ORDER BY remote_id
    `;

    return rows.map((row): RemotePlacement => ({
      id: row.remote_id,
      seriesId: row.series_id,
      uid: row.uid,
      recurrenceKey: row.recurrence_key,
      etag: row.etag,
    }));
  });

  /**
   * Commit provider bookkeeping and optional mirrored changes under the calendar and state preconditions.
   * Each affected series is rebuilt from its mirrored objects, so masters, instances and orphans can arrive in any order.
   */
  const applyRemoteChanges = Effect.fn(function* (
    calendarId: string,
    expectedCalendar: string,
    expectedState: string | null,
    state: SyncState,
    changes?: RemoteChanges,
  ) {
    const encoded = new Map<string, string>();

    for (const item of changes?.upserts ?? []) {
      encoded.set(item.id, yield* writeRemoteEntry(item.entry));
    }

    const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` });

    return yield* sql.withTransaction(
      Effect.gen(function* () {
        const [row] = yield* sql<DataRow>`
          SELECT data, version FROM ${calendars} WHERE id = ${calendarId} ${lock}
        `;

        if (row === undefined) return yield* new NotFound({ id: calendarId });

        if (row.version !== expectedCalendar) return yield* new StaleWrite({ id: calendarId });

        const stored = yield* saveSyncState(calendarId, state, expectedState);

        if (
          changes === undefined ||
          (!changes.replace && changes.upserts.length === 0 && changes.removals.length === 0)
        ) {
          return { changed: false, skipped: noneSkipped, state: stored.value };
        }

        const mirrored = yield* sql<
          Pick<RemoteRow, "remote_id" | "series_id" | "uid" | "recurrence_key">
        >`
          SELECT remote_id, series_id, uid, recurrence_key FROM ${remote} WHERE calendar_id = ${calendarId}
        `;

        const previousOwners = new Map(
          mirrored.flatMap(({ uid, recurrence_key, remote_id, series_id }) =>
            uid !== null && recurrence_key === null
              ? [[uid, { remote_id, series_id }] as const]
              : [],
          ),
        );

        const seriesOf = new Map(mirrored.map((entry) => [entry.remote_id, entry.series_id]));
        const affected = new Set<string>();

        if (changes.replace) {
          for (const entry of mirrored) affected.add(entry.series_id);
          seriesOf.clear();
        }

        for (const item of changes.upserts) {
          const previous = seriesOf.get(item.id);

          if (previous !== undefined) affected.add(previous);
          affected.add(item.seriesId);
          seriesOf.set(item.id, item.seriesId);
        }

        for (const id of changes.removals) {
          for (const [key, seriesId] of seriesOf) {
            if (key !== id && seriesId !== id) continue;
            affected.add(seriesId);
            seriesOf.delete(key);
          }
        }

        if (!changes.replace && affected.size === 0) {
          return { changed: false, skipped: noneSkipped, state: stored.value };
        }

        const items = new Map<string, { seriesId: string; etag: string | null; data: string }>();

        if (!changes.replace) {
          for (const seriesId of affected) {
            const existing = yield* sql<Pick<RemoteRow, "remote_id" | "etag" | "data">>`
              SELECT remote_id, etag, data FROM ${remote}
              WHERE calendar_id = ${calendarId} AND series_id = ${seriesId}
            `;

            for (const { remote_id: id, etag, data } of existing) {
              if (seriesOf.get(id) === seriesId) items.set(id, { seriesId, etag, data });
            }
          }
        }

        for (const item of changes.upserts) {
          if (seriesOf.get(item.id) !== item.seriesId) continue;

          items.set(item.id, {
            seriesId: item.seriesId,
            etag: item.etag,
            data: encoded.get(item.id) ?? "",
          });
        }

        const previousUids = new Set<string>();
        const claimed = new Set<string>();

        for (const entry of mirrored) {
          if (entry.uid === null) continue;

          if (affected.has(entry.series_id)) previousUids.add(entry.uid);
          else claimed.add(entry.uid);
        }

        const kept = new Set(claimed);
        const calendar = decodeCalendar(row).value;
        const produced = new Map<string, EditedSeries>();
        const placements = new Map<string, { uid: string | null; key: string | null }>();
        const skipped: Array<string> = [];
        const bySeries = Map.groupBy(items, ([, value]) => value.seriesId);

        const claim = Effect.fn(function* (uid: string, value: EditedSeries) {
          if (claimed.has(uid)) return false;

          if (!(yield* acceptsSeries(value, calendar.timeZone))) return false;
          claimed.add(uid);
          produced.set(uid, value);

          return true;
        });

        for (const seriesId of [...affected].sort()) {
          const members = (bySeries.get(seriesId) ?? [])
            .map(([id, value]) => ({ id, entry: readRemoteEntry(value.data) }))
            .sort((a, b) => a.id.localeCompare(b.id));

          const instances = members.flatMap(({ id, entry }) =>
            Predicate.isTagged(entry, "Instance") ? [{ id, entry }] : [],
          );

          const master = members.flatMap(({ id, entry }) =>
            Predicate.isTagged(entry, "Master") ? [{ id, ...entry }] : [],
          )[0];

          if (master !== undefined) {
            const event = { ...master.event, calendarId };
            const overrides = new Map<string, Override>();
            const accepted = new Set<string>();

            for (const override of master.overrides ?? []) {
              if (yield* acceptsSeries({ event, overrides: [override] }, calendar.timeZone)) {
                overrides.set(recurrenceKey(override.recurrenceId), override);
              } else {
                skipped.push(master.id);
              }
            }

            for (const {
              id,
              entry: { override },
            } of instances) {
              const key = recurrenceKey(override.recurrenceId);

              if (yield* acceptsSeries({ event, overrides: [override] }, calendar.timeZone)) {
                overrides.set(key, override);
                accepted.add(id);
              } else {
                skipped.push(id);
              }
            }

            const value = { event, overrides: [...overrides.values()] };

            const uid = (yield* claim(event.uid, value))
              ? event.uid
              : event.uid !== master.id &&
                  (yield* claim(master.id, { ...value, event: { ...event, uid: master.id } }))
                ? master.id
                : null;

            if (uid === null) skipped.push(seriesId);

            placements.set(master.id, { uid, key: null });

            for (const { id, entry } of instances) {
              placements.set(id, {
                uid: accepted.has(id) ? uid : null,
                key: recurrenceKey(entry.override.recurrenceId),
              });
            }

            continue;
          }

          for (const { id, entry } of instances) {
            const { standalone, override } = entry;
            const key = recurrenceKey(override.recurrenceId);

            if (standalone === undefined || override.cancelled) {
              placements.set(id, { uid: null, key });
              continue;
            }

            const value = { event: { ...standalone, uid: id, calendarId }, overrides: [] };
            const accepted = yield* claim(id, value);

            if (!accepted) skipped.push(id);
            placements.set(id, { uid: accepted ? id : null, key: null });
          }
        }

        for (const uid of produced.keys()) kept.add(uid);

        const current = new Map<string, EditedSeries>();

        if (changes.replace) {
          const rows = yield* readSeries(sql`calendar_id = ${calendarId}`);
          const series = yield* tryIcs(() => decodeSeries(rows));

          for (const { value } of series) {
            current.set(value.event.uid, value);
          }
        } else {
          for (const uid of new Set([...previousUids, ...produced.keys()])) {
            const found = yield* findEvent(calendarId, uid);

            if (found !== undefined) current.set(uid, found.value);
          }
        }

        const nextOwners = new Map(
          [...placements].flatMap(([remoteId, { uid, key }]) =>
            uid !== null && key === null ? [[uid, remoteId] as const] : [],
          ),
        );

        let changed = false;

        for (const [uid, value] of produced) {
          const prior = current.get(uid);
          const owner = previousOwners.get(uid);
          const next = nextOwners.get(uid);

          if (
            prior !== undefined &&
            next !== undefined &&
            owner?.remote_id === next &&
            owner.series_id === seriesOf.get(next) &&
            sameSeries(prior, value)
          )
            continue;

          yield* saveSeries(value, prior !== undefined, calendar.timeZone);
          changed = true;
        }

        for (const uid of current.keys()) {
          if (kept.has(uid) || (!changes.replace && !previousUids.has(uid))) continue;

          yield* deleteSeries(calendarId, uid);
          changed = true;
        }

        if (changes.replace) {
          yield* sql`DELETE FROM ${remote} WHERE calendar_id = ${calendarId}`;
        } else {
          for (const seriesId of affected) {
            yield* sql`
              DELETE FROM ${remote} WHERE calendar_id = ${calendarId} AND series_id = ${seriesId}
            `;
          }
        }

        for (const seriesId of affected) {
          for (const [id, value] of bySeries.get(seriesId) ?? []) {
            const placement = placements.get(id);

            yield* sql`
              INSERT INTO ${remote} (calendar_id, remote_id, series_id, uid, recurrence_key, etag, data)
              VALUES (${calendarId}, ${id}, ${seriesId}, ${placement?.uid ?? null},
                ${placement?.key ?? null}, ${value.etag}, ${value.data})
            `;
          }
        }

        if (changed) {
          yield* touchCalendar(calendarId, expectedCalendar);
          yield* notifyChange;
        }

        return { changed, skipped: noneSkipped.concat(skipped), state: stored.value };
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
    applyRemoteChanges,
    listRemoteItems,
    changes,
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
  static layer(options: CalendarStoreOptions = {}) {
    return Layer.effect(CalendarStore, makeStore(options));
  }

  /** Apply pending migrations for the namespace before opening the store. */
  static layerMigrated(options: CalendarStoreOptions = {}) {
    return CalendarStore.layer(options).pipe(
      Layer.provide(Layer.effectDiscard(migrateCalendar(options))),
    );
  }
}
