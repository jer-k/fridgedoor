import { Event } from "@fridgedoor/calendar/model";
import { CalendarStore, calendarTables, selectIds } from "@fridgedoor/calendar/sql";
import { InvalidCalendarRequest } from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type {
  Departure,
  EventReminderException,
  EventTravel,
  OccurrenceQuery,
} from "@fridgedoor/domain/calendar";
import { Context, Effect, Layer, Predicate, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, Statement } from "effect/sql";
import { CalendarNamespace } from "../database.ts";
import { eventReminderExceptionsTable, eventTravelTable } from "../migrations/index.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

interface TravelRow {
  readonly data: string;
  readonly event_version: string;
  readonly travel_minutes: number | null;
  readonly version: string | null;
  readonly previous_version: string | null;
}

type EventKey = { readonly calendarId: string; readonly uid: string };

const readEvent = Schema.decodeSync(Schema.fromJsonString(Event));

const toSetting = (row: TravelRow): typeof EventTravel.Type => ({
  travelMinutes: row.travel_minutes,
  version: row.version,
  eventVersion: row.event_version,
});

const latestInstant = Temporal.Instant.from("+275760-09-13T00:00:00Z");

const departureRange = ({ from, to }: typeof OccurrenceQuery.Type) =>
  Effect.try({
    try: () => {
      const start = Temporal.Instant.from(from);
      const end = Temporal.Instant.from(to);

      if (Temporal.Instant.compare(start, end) > 0) throw new RangeError();

      return { start, end };
    },
    catch: () => new InvalidCalendarRequest({ message: "Expected an ordered instant range" }),
  });

const makeTravelService = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
  const { notify } = yield* HouseholdChanges;
  const names = yield* calendarTables({ tablePrefix: namespace }).pipe(Effect.orDie);
  const events = sql(names.events);
  const travel = sql(eventTravelTable);
  const exceptions = sql(eventReminderExceptionsTable);

  const lockEvent = Effect.fnUntraced(function* ({ calendarId, uid }: EventKey) {
    const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` });

    const [event] = yield* sql`SELECT uid FROM ${events}
      WHERE calendar_id = ${calendarId} AND uid = ${uid} ${lock}`;

    if (event === undefined) return yield* new NotFound({ id: uid });
  });

  const read = Effect.fn(function* ({ calendarId, uid }: EventKey) {
    const [row] = yield* sql<TravelRow>`
      SELECT e.data, e.version AS event_version, t.travel_minutes, t.version, t.previous_version
      FROM ${events} e LEFT JOIN ${travel} t
        ON t.namespace = ${namespace} AND t.calendar_id = e.calendar_id AND t.uid = e.uid
      WHERE e.calendar_id = ${calendarId} AND e.uid = ${uid}
    `;

    if (row === undefined) return yield* new NotFound({ id: uid });

    return row;
  });

  const get = (key: EventKey) => read(key).pipe(Effect.map(toSetting));

  const set = Effect.fn(function* (key: EventKey, request: typeof EventTravel.Type) {
    const { calendarId, uid } = key;
    yield* lockEvent(key);

    const row = yield* read(key);
    const current = toSetting(row);
    const { travelMinutes } = request;

    if (request.eventVersion !== current.eventVersion) return yield* new Conflict({ id: uid });

    if (
      travelMinutes === current.travelMinutes &&
      (request.version === current.version || request.version === row.previous_version)
    ) {
      return current;
    }

    if (request.version !== current.version) return yield* new Conflict({ id: uid });

    if (travelMinutes !== null) {
      const master = readEvent(row.data);

      if (Predicate.isTagged(master.start, "Date") || master.status === "cancelled") {
        return yield* new InvalidCalendarRequest({
          message: "Travel requires an active timed event",
        });
      }
    }

    const version = SecureRandom.uuidV4Unsafe();

    yield* sql`
      INSERT INTO ${travel} (namespace, calendar_id, uid, travel_minutes, version, previous_version)
      VALUES (${namespace}, ${calendarId}, ${uid}, ${travelMinutes}, ${version}, ${current.version})
      ON CONFLICT (namespace, calendar_id, uid) DO UPDATE SET
        travel_minutes = excluded.travel_minutes, version = excluded.version,
        previous_version = excluded.previous_version
    `;
    yield* notify;

    return { travelMinutes, version, eventVersion: current.eventVersion };
  }, sql.withTransaction);

  const readException = Effect.fnUntraced(function* ({ calendarId, uid }: EventKey) {
    const [row] = yield* sql<{
      data: string;
      event_version: string;
      allowed: boolean | number | null;
      version: string | null;
      previous_version: string | null;
    }>`
      SELECT e.data, e.version AS event_version, x.allowed, x.version, x.previous_version
      FROM ${events} e LEFT JOIN ${exceptions} x
        ON x.namespace = ${namespace} AND x.calendar_id = e.calendar_id AND x.uid = e.uid
      WHERE e.calendar_id = ${calendarId} AND e.uid = ${uid}
    `;

    if (row === undefined) return yield* new NotFound({ id: uid });

    return {
      current: {
        allowed: Boolean(row.allowed),
        version: row.version,
        eventVersion: row.event_version,
      },
      data: row.data,
      previousVersion: row.previous_version,
    };
  });

  const getReminderException = (key: EventKey) =>
    readException(key).pipe(Effect.map(({ current }) => current));

  const setReminderException = Effect.fnUntraced(function* (
    key: EventKey,
    request: typeof EventReminderException.Type,
  ) {
    yield* lockEvent(key);

    const { calendarId, uid } = key;
    const { current, data, previousVersion } = yield* readException(key);
    const { allowed } = request;

    if (request.eventVersion !== current.eventVersion) return yield* new Conflict({ id: uid });

    if (
      allowed === current.allowed &&
      (request.version === current.version || request.version === previousVersion)
    )
      return current;

    if (request.version !== current.version) return yield* new Conflict({ id: uid });

    if (allowed) {
      const master = readEvent(data);

      if (Predicate.isTagged(master.start, "Date") || master.status === "cancelled")
        return yield* new InvalidCalendarRequest({
          message: "A reminder exception requires an active timed event",
        });
    }

    const version = SecureRandom.uuidV4Unsafe();

    yield* sql`
      INSERT INTO ${exceptions} (namespace, calendar_id, uid, allowed, version, previous_version)
      VALUES (${namespace}, ${calendarId}, ${uid}, ${Number(allowed)} <> 0, ${version}, ${current.version})
      ON CONFLICT (namespace, calendar_id, uid) DO UPDATE SET
        allowed = excluded.allowed, version = excluded.version, previous_version = excluded.previous_version
    `;
    yield* notify;

    return { allowed, version, eventVersion: current.eventVersion };
  }, sql.withTransaction);

  const allowedReminderSeries = sql<EventKey>`
    SELECT calendar_id AS "calendarId", uid FROM ${exceptions}
    WHERE namespace = ${namespace} AND allowed
  `;

  const departures = Effect.fn(function* (
    query: typeof OccurrenceQuery.Type,
    scope: ReadonlyArray<string> | Statement.Fragment | undefined,
  ) {
    const { start, end } = yield* departureRange(query);

    if (start.equals(end)) return [];

    const calendarFilter = Statement.isFragment(scope)
      ? sql`AND calendar_id IN (${scope})`
      : scope === undefined
        ? sql``
        : sql`AND calendar_id IN (${selectIds(sql, scope)})`;

    const active = sql`FROM ${travel}
      WHERE namespace = ${namespace} AND travel_minutes IS NOT NULL ${calendarFilter}`;

    const { occurrences, settings } = yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql.onDialectOrElse({
          pg: () => sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`,
          orElse: () => Effect.void,
        });

        const settings = yield* sql<{
          calendar_id: string;
          uid: string;
          travel_minutes: number;
          event_version: string;
          travel_version: string;
        }>`
          SELECT t.calendar_id, t.uid, t.travel_minutes, e.version AS event_version, t.version AS travel_version
          FROM (SELECT calendar_id, uid, travel_minutes, version ${active}) t
          JOIN ${events} e ON e.calendar_id = t.calendar_id AND e.uid = t.uid
        `;

        if (settings.length === 0) return { occurrences: [], settings };

        const minutes = settings.reduce((max, row) => Math.max(max, row.travel_minutes), 0);

        const searchEnd =
          Temporal.Instant.compare(end, latestInstant.subtract({ minutes })) > 0
            ? latestInstant
            : end.add({ minutes });

        const occurrences = yield* store.occurrences(
          { from: start, to: searchEnd, timeZone: query.timeZone },
          undefined,
          sql`SELECT calendar_id, uid ${active}`,
        );

        return { occurrences, settings };
      }),
    );

    const settingsByEvent = new Map(
      settings.map((row) => [JSON.stringify([row.calendar_id, row.uid]), row]),
    );

    const result: Array<typeof Departure.Type> = [];

    for (const occurrence of occurrences) {
      if (!("startInstant" in occurrence)) continue;

      const setting = settingsByEvent.get(
        JSON.stringify([occurrence.event.calendarId, occurrence.uid]),
      );

      if (setting === undefined) continue;

      const {
        travel_minutes: travelMinutes,
        event_version: eventVersion,
        travel_version: travelVersion,
      } = setting;

      const departure = Temporal.Instant.from(occurrence.startInstant).subtract({
        minutes: travelMinutes,
      });

      if (
        Temporal.Instant.compare(departure, start) >= 0 &&
        Temporal.Instant.compare(departure, end) < 0
      ) {
        result.push({
          occurrence,
          travelMinutes,
          eventVersion,
          travelVersion,
          departureInstant: departure.toString(),
        });
      }
    }

    return result.sort((a, b) => Temporal.Instant.compare(a.departureInstant, b.departureInstant));
  });

  return {
    get,
    set,
    getReminderException,
    setReminderException,
    allowedReminderSeries,
    departures,
  };
});

/** Household event settings and the departure times derived from travel minutes. */
export class TravelService extends Context.Service<
  TravelService,
  Effect.Success<typeof makeTravelService>
>()("@fridgedoor/server/TravelService") {
  static readonly layer = Layer.effect(this, makeTravelService);
}
