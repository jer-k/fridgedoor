import { assert } from "@effect/vitest";
import type { AllowanceReceipt } from "@fridgedoor/domain/allowances";
import { Effect, Predicate, Result } from "effect";
import type { Observation } from "everystate";
import { allowanceEntriesTable } from "../../src/allowances/migration.ts";
import type { allowanceFixture } from "./allowances-fixture.ts";
import { taskId } from "./allowances-fixture.ts";

type Fixture = Effect.Success<ReturnType<typeof allowanceFixture>>;

type Reply = Result.Result<AllowanceReceipt, { readonly _tag: string }>;

export function ledgerRecorder(fixture: Fixture, tasks: number, seedChanges: number) {
  const trace: Observation[] = [];
  const incarnations: string[] = [];
  const entriesInReceiptOrder: string[] = [];
  const sql = fixture.sql;

  const incarnationOf = (id: string) => {
    if (!incarnations.includes(id)) incarnations.push(id);

    return incarnations.indexOf(id) + 1;
  };

  const observe = Effect.fnUntraced(function* (step?: Omit<Observation, "state">, reply?: Reply) {
    const { accounts } = yield* fixture.allowance.list();
    const [account] = accounts;
    const changes = (yield* fixture.changes) - seedChanges;

    const rows = yield* sql<{
      id: string;
      amount_minor: number | bigint;
      earning_id: string | null;
      reverses_id: string | null;
      member_incarnation: string;
    }>`SELECT id, amount_minor, earning_id, reverses_id, member_incarnation
       FROM ${sql(allowanceEntriesTable)}`;

    const receipt = reply === undefined || Result.isFailure(reply) ? undefined : reply.success;

    for (const { id } of receipt?.entries ?? []) {
      if (!entriesInReceiptOrder.includes(id)) entriesInReceiptOrder.push(id);
    }

    assert.sameMembers(
      rows.map(({ id }) => id),
      entriesInReceiptOrder,
    );

    const history = yield* fixture.allowance.history();

    const entryPositions = history.entries.map(({ source, id }) => ({
      id,
      earning: Predicate.isTagged(source, "Chore")
        ? Array.from({ length: tasks }, (_, i) => taskId(i + 1)).indexOf(source.taskId) + 1
        : 0,
    }));

    const entries = entriesInReceiptOrder.map((id) => {
      const row = rows.find((entry) => entry.id === id);
      assert.isDefined(row);
      const source = entryPositions.find((entry) => entry.id === id);
      assert.isDefined(source);

      return {
        amount: Number(row.amount_minor),
        account: incarnationOf(row.member_incarnation),
        earning: row.earning_id === null ? 0 : source.earning,
        prior: row.reverses_id === null ? 0 : entriesInReceiptOrder.indexOf(row.reverses_id) + 1,
      };
    });

    const state: NonNullable<Observation["state"]> = {
      entries,
      changes,
      live: account !== undefined,
      balance: account?.balanceMinor ?? 0,
    };

    if (account !== undefined) state["incarnation"] = incarnationOf(account.memberIncarnation);

    if (receipt !== undefined) {
      state["outcome"] = "receipt";
      state["returned"] = { balance: receipt.balanceMinor, "...": 0 };
    } else if (reply !== undefined && Result.isFailure(reply)) {
      state["outcome"] = reply.failure._tag;
    }

    trace.push({ ...step, state });
  });

  return { trace, observe };
}
