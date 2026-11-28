import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/Calendar";
import type { CalendarSource, MemberDetails } from "@fridgedoor/domain/Calendar";
import { Context, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, SqlError } from "effect/sql";
import { CalendarNamespace } from "./Database.ts";
import { membersTable, ownersTable } from "./migrations/index.ts";

interface MemberRow extends MemberDetails {
  readonly id: string;
  readonly version: string;
}

interface OwnerRow {
  readonly calendar_id: string;
  readonly member_id: string | null;
  readonly source: CalendarSource;
}

const makeHousehold = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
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

  const listOwners = () =>
    sql<OwnerRow>`
      SELECT calendar_id, member_id, source FROM ${owners} WHERE namespace = ${namespace}
    `.pipe(
      Effect.map((rows) => new Map(rows.map((row) => [row.calendar_id, row]))),
      Effect.orDie,
    );

  const ownerFor = (calendarId: string) =>
    sql<OwnerRow>`
      SELECT calendar_id, member_id, source FROM ${owners}
      WHERE namespace = ${namespace} AND calendar_id = ${calendarId}
    `.pipe(
      Effect.map((rows) => rows[0]),
      Effect.orDie,
    );

  const calendarsFor = (memberIds: ReadonlyArray<string>) => {
    if (memberIds.length === 0) return Effect.succeed([]);

    return sql<Pick<OwnerRow, "calendar_id">>`
      SELECT calendar_id FROM ${owners} WHERE namespace = ${namespace} AND member_id IN ${sql.in(memberIds)}
    `.pipe(
      Effect.map((rows) => rows.map((row) => row.calendar_id)),
      Effect.orDie,
    );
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
    listOwners,
    ownerFor,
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
