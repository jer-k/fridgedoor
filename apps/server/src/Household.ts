import { Calendar } from "@fridgedoor/calendar/model";
import { CalendarStore, NotFound as StoreNotFound, calendarTables } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/Calendar";
import type { CalendarSource, MemberDetails } from "@fridgedoor/domain/Calendar";
import { Context, Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, SqlError, type Statement } from "effect/sql";
import { CalendarNamespace } from "./Database.ts";
import { membersTable, ownersTable } from "./migrations/index.ts";

interface MemberRow extends MemberDetails {
  readonly id: string;
  readonly version: string;
}

interface CalendarRow {
  readonly data: string;
  readonly version: string;
  readonly member_id: string | null;
  readonly source: CalendarSource | null;
}

const decodeCalendar = Schema.decodeEffect(Schema.fromJsonString(Calendar));

const readCalendar = ({ data, version, member_id, source }: CalendarRow) =>
  Effect.map(decodeCalendar(data), (value) => ({
    value,
    version,
    ownerId: member_id,
    source: source ?? "local",
  }));

const makeHousehold = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
  const names = yield* calendarTables({ tablePrefix: namespace }).pipe(Effect.orDie);
  const calendars = sql(names.calendars);
  const members = sql(membersTable);
  const owners = sql(ownersTable);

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
    sql.withTransaction(Effect.tap(effect, () => store.notifyChange));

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
    SELECT c.data, c.version, o.member_id, o.source
    FROM ${calendars} c LEFT JOIN ${owners} o
      ON o.calendar_id = c.id AND o.namespace = ${namespace}
  `;

  const listCalendars = () =>
    sql<CalendarRow>`${calendarRows()} ORDER BY c.id`.pipe(
      Effect.flatMap((rows) => Effect.forEach(rows, readCalendar)),
      Effect.orDie,
    );

  const getCalendar = Effect.fn(function* (id: string) {
    const [row] = yield* sql<CalendarRow>`${calendarRows()} WHERE c.id = ${id}`;

    if (row === undefined) return yield* new StoreNotFound({ id });

    return yield* readCalendar(row);
  });

  const calendarsFor = (
    memberIds: ReadonlyArray<string>,
    calendarIds?: ReadonlyArray<string>,
  ): Statement.Fragment => {
    const selected =
      calendarIds === undefined ? sql`` : sql`AND ${sql.in("calendar_id", calendarIds)}`;

    return sql`
      SELECT calendar_id AS id FROM ${owners}
      WHERE namespace = ${namespace} AND ${sql.in("member_id", memberIds)} ${selected}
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
