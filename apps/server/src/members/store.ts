import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { MemberDetails } from "@fridgedoor/domain/members";
import { Context, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, SqlError } from "effect/sql";
import { checkMemberRemoval } from "../allowances/removal.ts";
import { allowanceAccountsTable } from "../allowances/migration.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { membersTable } from "../migrations/index.ts";
import { rewardAccountsTable } from "../rewards/migration.ts";
import { reviseRewardBalances, rewardTransaction } from "../rewards/write.ts";

interface MemberRow extends MemberDetails {
  readonly id: string;
  readonly version: string;
}

const makeMemberStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const members = sql(membersTable);
  const accounts = sql(rewardAccountsTable);
  const transact = rewardTransaction(sql);

  const list = () =>
    sql<MemberRow>`SELECT id, name, colour, version FROM ${members} ORDER BY id`.pipe(Effect.orDie);

  const get = Effect.fn(
    function* (id: string) {
      const [row] =
        yield* sql<MemberRow>`SELECT id, name, colour, version FROM ${members} WHERE id = ${id}`;

      if (row === undefined) return yield* new NotFound({ id });

      return row;
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  const write = <A, E>(effect: Effect.Effect<A, E>) => transact(Effect.tap(effect, () => notify));

  const create = Effect.fn(
    function* (id: string, details: MemberDetails) {
      const { name, colour } = details;
      const version = SecureRandom.uuidV4Unsafe();

      const [row] = yield* sql<MemberRow>`
      INSERT INTO ${members} (id, name, colour, version)
      VALUES (${id}, ${name}, ${colour}, ${version})
      ON CONFLICT (id) DO NOTHING RETURNING id, name, colour, version
    `;

      if (row === undefined) return yield* new Conflict({ id });

      const incarnation = SecureRandom.uuidV4Unsafe();
      yield* sql`INSERT INTO ${accounts} (member_id, incarnation, balance_version, goal_version)
        VALUES (${id}, ${incarnation}, ${incarnation}, ${incarnation})`;

      yield* sql`INSERT INTO ${sql(allowanceAccountsTable)} (member_id, incarnation, ledger_version)
        VALUES (${id}, ${incarnation}, ${incarnation})`;

      return row;
    },
    write,
    Effect.catchTag("SqlError", Effect.die),
  );

  const update = Effect.fn(
    function* (id: string, details: MemberDetails, expected: string) {
      const { name, colour } = details;
      const version = SecureRandom.uuidV4Unsafe();

      const [row] = yield* sql<MemberRow>`
      UPDATE ${members} SET name = ${name}, colour = ${colour}, version = ${version}
      WHERE id = ${id} AND version = ${expected} RETURNING id, name, colour, version
    `;

      if (row === undefined) {
        yield* get(id);

        return yield* new Conflict({ id });
      }

      yield* reviseRewardBalances(sql, sql`${id}`);

      return row;
    },
    write,
    Effect.catchTag("SqlError", Effect.die),
  );

  const remove = Effect.fn(
    function* (id: string, expected: string) {
      yield* checkMemberRemoval(sql, id, expected);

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
        yield* get(id);

        return yield* new Conflict({ id });
      }
    },
    write,
    Effect.catchTag("SqlError", Effect.die),
  );

  return { list, get, create, update, remove };
});

/** Household members, with optimistic versions and change notifications. */
export class MemberStore extends Context.Service<
  MemberStore,
  Effect.Success<typeof makeMemberStore>
>()("@fridgedoor/server/MemberStore") {
  static readonly layer = Layer.effect(this, makeMemberStore);
}
