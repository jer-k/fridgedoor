import { Calendar } from "@fridgedoor/calendar/model";
import { NotFound as StoreNotFound, calendarTables, selectIds } from "@fridgedoor/calendar/sql";
import { ReadOnlyCalendar } from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { CalendarSource, StoredCalendar } from "@fridgedoor/domain/calendar";
import type { MemberDetails } from "@fridgedoor/domain/members";
import { Context, Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, SqlError, type Statement } from "effect/sql";
import { CalendarNamespace } from "../database.ts";
import {
  IcsFeedAliases,
  icsAliasCalendarId,
  icsAliasReferencePrefix,
  icsAliasUnavailable,
} from "../feeds/ics-feed-aliases.ts";
import {
  caldavCalendarsTable,
  googleCalendarsTable,
  membersTable,
  ownersTable,
  subscriptionsTable,
} from "../migrations/index.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

interface MemberRow extends MemberDetails {
  readonly id: string;
  readonly version: string;
}

interface CalendarRow {
  readonly data: string;
  readonly version: string;
  readonly member_id: string | null;
  readonly source: CalendarSource | null;
  readonly private_ics: number;
  readonly poll_interval_seconds: number | null;
  readonly enabled: number | null;
  readonly next_attempt_at: string | null;
  readonly last_sync_at: string | null;
  readonly last_error: string | null;
  readonly caldav_account_id: string | null;
  readonly caldav_href: string | null;
  readonly caldav_poll_interval_seconds: number | null;
  readonly caldav_enabled: number | null;
  readonly caldav_next_attempt_at: string | null;
  readonly google_account_id: string | null;
  readonly google_calendar_id: string | null;
  readonly google_poll_interval_seconds: number | null;
  readonly google_enabled: number | null;
  readonly google_next_attempt_at: string | null;
}

const decodeCalendar = Schema.decodeEffect(Schema.fromJsonString(Calendar));

const readCalendar = (row: CalendarRow, configuredAliasIds: ReadonlySet<string>) =>
  Effect.map(decodeCalendar(row.data), (value): typeof StoredCalendar.Type => {
    const calendar = {
      value,
      version: row.version,
      ownerId: row.member_id,
      source: row.source ?? "local",
    };

    if (calendar.source === "ics") {
      const unavailable = row.private_ics === 1 && !configuredAliasIds.has(value.id);

      return {
        ...calendar,
        sync: {
          enabled: row.enabled === 1,
          pollIntervalSeconds: row.poll_interval_seconds ?? 900,
          lastSyncAt: row.last_sync_at,
          lastError: unavailable ? icsAliasUnavailable : row.last_error,
          nextAttemptAt: unavailable ? null : row.next_attempt_at,
        },
      };
    }

    if (
      calendar.source === "caldav" &&
      row.caldav_account_id !== null &&
      row.caldav_href !== null
    ) {
      return {
        ...calendar,
        caldav: { accountId: row.caldav_account_id, href: row.caldav_href },
        sync: {
          enabled: row.caldav_enabled === 1,
          pollIntervalSeconds: row.caldav_poll_interval_seconds ?? 300,
          lastSyncAt: row.last_sync_at,
          lastError: row.last_error,
          nextAttemptAt: row.caldav_next_attempt_at,
        },
      };
    }

    if (
      calendar.source !== "google" ||
      row.google_account_id === null ||
      row.google_calendar_id === null
    ) {
      return calendar;
    }

    return {
      ...calendar,
      google: { accountId: row.google_account_id, calendarId: row.google_calendar_id },
      sync: {
        enabled: row.google_enabled === 1,
        pollIntervalSeconds: row.google_poll_interval_seconds ?? 300,
        lastSyncAt: row.last_sync_at,
        lastError: row.last_error,
        nextAttemptAt: row.google_next_attempt_at,
      },
    };
  });

const makeHousehold = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const namespace = yield* CalendarNamespace;
  const { notify } = yield* HouseholdChanges;
  const aliases = yield* IcsFeedAliases;
  const configuredAliasIds = new Set(Array.from(aliases.keys(), icsAliasCalendarId));
  const names = yield* calendarTables({ tablePrefix: namespace }).pipe(Effect.orDie);
  const calendars = sql(names.calendars);
  const members = sql(membersTable);
  const owners = sql(ownersTable);
  const subscriptions = sql(subscriptionsTable);
  const caldavCalendars = sql(caldavCalendarsTable);
  const googleCalendars = sql(googleCalendarsTable);
  const sync = sql(names.syncState);

  const listMembers = () =>
    sql<MemberRow>`SELECT id, name, colour, version FROM ${members} ORDER BY id`.pipe(Effect.orDie);

  const getMember = Effect.fn(
    function* (id: string) {
      const [row] =
        yield* sql<MemberRow>`SELECT id, name, colour, version FROM ${members} WHERE id = ${id}`;

      if (row === undefined) return yield* new NotFound({ id });

      return row;
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  const writeMember = <A, E>(effect: Effect.Effect<A, E>) =>
    sql.withTransaction(Effect.tap(effect, () => notify));

  const createMember = Effect.fn(
    function* (id: string, details: MemberDetails) {
      const { name, colour } = details;
      const version = SecureRandom.uuidV4Unsafe();

      const [row] = yield* sql<MemberRow>`
      INSERT INTO ${members} (id, name, colour, version)
      VALUES (${id}, ${name}, ${colour}, ${version})
      ON CONFLICT (id) DO NOTHING RETURNING id, name, colour, version
    `;

      if (row === undefined) return yield* new Conflict({ id });

      return row;
    },
    writeMember,
    Effect.catchTag("SqlError", Effect.die),
  );

  const updateMember = Effect.fn(
    function* (id: string, details: MemberDetails, expected: string) {
      const { name, colour } = details;
      const version = SecureRandom.uuidV4Unsafe();

      const [row] = yield* sql<MemberRow>`
      UPDATE ${members} SET name = ${name}, colour = ${colour}, version = ${version}
      WHERE id = ${id} AND version = ${expected} RETURNING id, name, colour, version
    `;

      if (row === undefined) {
        yield* getMember(id);

        return yield* new Conflict({ id });
      }

      return row;
    },
    writeMember,
    Effect.catchTag("SqlError", Effect.die),
  );

  const deleteMember = Effect.fn(
    function* (id: string, expected: string) {
      const [row] = yield* sql`
      DELETE FROM ${members} WHERE id = ${id} AND version = ${expected} RETURNING id
    `.pipe(
        Effect.catchTag("SqlError", (error) =>
          error.reason instanceof SqlError.ConstraintError
            ? new Conflict({ id })
            : Effect.die(error),
        ),
      );

      if (row === undefined) {
        yield* getMember(id);

        return yield* new Conflict({ id });
      }
    },
    writeMember,
    Effect.catchTag("SqlError", Effect.die),
  );

  const calendarRows = () => sql`
    SELECT c.data, c.version, o.member_id, o.source,
      CASE WHEN s.url LIKE ${icsAliasReferencePrefix + "%"} THEN 1 ELSE 0 END AS private_ics,
      s.poll_interval_seconds, s.enabled, s.next_attempt_at, f.last_sync_at, f.last_error,
      g.account_id AS google_account_id, g.google_calendar_id,
      g.poll_interval_seconds AS google_poll_interval_seconds, g.enabled AS google_enabled,
      g.next_attempt_at AS google_next_attempt_at,
      d.account_id AS caldav_account_id, d.href AS caldav_href,
      d.poll_interval_seconds AS caldav_poll_interval_seconds, d.enabled AS caldav_enabled,
      d.next_attempt_at AS caldav_next_attempt_at
    FROM ${calendars} c LEFT JOIN ${owners} o
      ON o.calendar_id = c.id AND o.namespace = ${namespace}
    LEFT JOIN ${subscriptions} s ON s.namespace = o.namespace AND s.calendar_id = o.calendar_id
    LEFT JOIN ${googleCalendars} g ON g.namespace = o.namespace AND g.calendar_id = o.calendar_id
    LEFT JOIN ${caldavCalendars} d ON d.namespace = o.namespace AND d.calendar_id = o.calendar_id
    LEFT JOIN ${sync} f ON f.calendar_id = c.id
  `;

  const listCalendars = () =>
    sql<CalendarRow>`${calendarRows()} ORDER BY c.id`.pipe(
      Effect.flatMap((rows) =>
        Effect.forEach(rows, (row) => readCalendar(row, configuredAliasIds)),
      ),
      Effect.orDie,
    );

  const getCalendar = Effect.fn(function* (id: string) {
    const [row] = yield* sql<CalendarRow>`${calendarRows()} WHERE c.id = ${id}`;

    if (row === undefined) return yield* new StoreNotFound({ id });

    return yield* readCalendar(row, configuredAliasIds);
  });

  const writeEvents = <A, E, R>(calendarId: string, operation: Effect.Effect<A, E, R>) =>
    sql
      .withTransaction(
        Effect.gen(function* () {
          const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE OF c`, orElse: () => sql`` });

          const [row] = yield* sql<{ readonly source: CalendarSource | null }>`
        SELECT o.source FROM ${calendars} c LEFT JOIN ${owners} o
          ON o.calendar_id = c.id AND o.namespace = ${namespace}
        WHERE c.id = ${calendarId} ${lock}
      `;

          if (row === undefined) return yield* new NotFound({ id: calendarId });

          if (row.source !== null && row.source !== "local") {
            return yield* new ReadOnlyCalendar({ id: calendarId });
          }

          return yield* operation;
        }),
      )
      .pipe(Effect.catchTag("SqlError", Effect.die));

  const calendarsFor = (
    memberIds: ReadonlyArray<string>,
    calendarIds?: ReadonlyArray<string>,
  ): Statement.Fragment => {
    const selected =
      calendarIds === undefined ? sql`` : sql`AND calendar_id IN (${selectIds(sql, calendarIds)})`;

    return sql`
      SELECT calendar_id AS id FROM ${owners}
      WHERE namespace = ${namespace} AND member_id IN (${selectIds(sql, memberIds)}) ${selected}
    `;
  };

  const setOwner = (calendarId: string, memberId: string | null, source: CalendarSource) =>
    sql`
      INSERT INTO ${owners} (namespace, calendar_id, member_id, source)
      VALUES (${namespace}, ${calendarId}, ${memberId}, ${source})
      ON CONFLICT (namespace, calendar_id) DO UPDATE SET member_id = excluded.member_id, source = excluded.source
    `.pipe(
      Effect.catchTag("SqlError", (error) =>
        memberId !== null && error.reason instanceof SqlError.ConstraintError
          ? new NotFound({ id: memberId })
          : Effect.die(error),
      ),
    );

  const removeOwner = (calendarId: string) =>
    sql`DELETE FROM ${owners} WHERE namespace = ${namespace} AND calendar_id = ${calendarId}`.pipe(
      Effect.orDie,
    );

  return {
    listMembers,
    getMember,
    createMember,
    updateMember,
    deleteMember,
    listCalendars,
    getCalendar,
    writeEvents,
    calendarsFor,
    setOwner,
    removeOwner,
  };
});

export class Household extends Context.Service<Household, Effect.Success<typeof makeHousehold>>()(
  "@fridgedoor/server/Household",
) {
  static readonly layer = Layer.effect(Household, makeHousehold);
}
