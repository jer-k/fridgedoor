import {
  AllowanceCorrectionSource,
  AllowancePaymentSource,
  AllowanceCreditClearanceSource,
  type AllowanceCreditClearance,
  type AllowanceDecline,
  AllowanceReceipt,
  type AllowanceApproval,
  type AllowanceCorrection,
  type AllowanceEntry,
  type AllowancePayment,
} from "@fridgedoor/domain/allowances";
import { Conflict, DatabaseUnavailable, NotFound } from "@fridgedoor/domain/shared";
import { Clock, Context, Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, type SqlError } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { tasksTable } from "../migrations/index.ts";
import { rewardTransaction } from "../rewards/write.ts";
import {
  allowanceAccountsTable,
  allowanceChoresTable,
  allowanceEntriesTable,
  allowanceRatesTable,
  allowanceReceiptsTable,
} from "./migration.ts";
import { allowanceReads, decodeEntry } from "./read.ts";
import { checkPendingChoreBonuses } from "./removal.ts";

type Posting =
  | typeof AllowanceApproval.Type
  | typeof AllowanceDecline.Type
  | typeof AllowanceCreditClearance.Type
  | typeof AllowancePayment.Type
  | typeof AllowanceCorrection.Type;

interface PendingEntry {
  readonly id?: string;
  readonly decline?: AllowanceEntry["decline"];
  readonly amountMinor: number;
  readonly source: AllowanceEntry["source"];
  readonly earningId?: string;
  readonly reversesId?: string;
}

type MemberSnapshot = Pick<AllowanceEntry, "memberId" | "memberName" | "memberIncarnation">;

const decodeReceipt = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceReceipt));

const databaseUnavailable = () => new DatabaseUnavailable();

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const accounts = sql(allowanceAccountsTable);
  const rates = sql(allowanceRatesTable);
  const chores = sql(allowanceChoresTable);
  const entries = sql(allowanceEntriesTable);
  const receipts = sql(allowanceReceiptsTable);
  const transact = rewardTransaction(sql);
  const { list, readAccount, getChore, candidates, history } = allowanceReads(sql);

  const review = Effect.fn(
    function* (memberId: string) {
      const current = yield* readAccount(memberId);

      return { account: current.account, candidates: yield* candidates(current) };
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const setWeekly = Effect.fn(
    function* (id: string, amountMinor: number, version: string) {
      const { account } = yield* readAccount(id);
      const current = account.weekly;

      if (current.version !== version) return yield* new Conflict({ id });

      if (current.amountMinor === amountMinor) return account;

      const start = current.nextEffectiveFrom;

      yield* sql`UPDATE ${accounts} SET time_zone = ${current.timeZone} WHERE member_id = ${id}`;
      yield* sql`INSERT INTO ${rates} (member_incarnation, effective_from, amount_minor, version)
        VALUES (${account.memberIncarnation}, ${start}, ${amountMinor}, ${SecureRandom.uuidV4Unsafe()})
        ON CONFLICT (member_incarnation, effective_from) DO UPDATE
        SET amount_minor = excluded.amount_minor, version = excluded.version`;
      yield* notify;

      return (yield* readAccount(id)).account;
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const setChore = Effect.fn(
    function* (id: string, amountMinor: number, version: string) {
      const current = yield* getChore(id);

      if (current.version !== version || (!current.eligible && amountMinor > 0)) {
        return yield* new Conflict({ id });
      }

      if (current.amountMinor === amountMinor) return current;

      if (amountMinor === 0) yield* checkPendingChoreBonuses(sql, id);

      yield* sql`INSERT INTO ${chores} (task_id, incarnation, amount_minor, version)
        SELECT id, incarnation, ${amountMinor}, ${SecureRandom.uuidV4Unsafe()} FROM ${sql(tasksTable)} WHERE id = ${id}
        ON CONFLICT (task_id) DO UPDATE SET amount_minor = excluded.amount_minor,
          version = excluded.version`;
      yield* notify;

      return yield* getChore(id);
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const post = Effect.fn(function* (
    requestId: string,
    member: MemberSnapshot,
    balanceMinor: number,
    drafts: ReadonlyArray<PendingEntry>,
  ) {
    const at = yield* Clock.currentTimeMillis;
    const recordedAt = Temporal.Instant.fromEpochMilliseconds(at).toString();
    const result: AllowanceEntry[] = [];

    for (const { id, decline, amountMinor, source, earningId, reversesId } of drafts) {
      const snapshot = {
        id: id ?? SecureRandom.uuidV4Unsafe(),
        memberId: member.memberId,
        memberName: member.memberName,
        memberIncarnation: member.memberIncarnation,
        amountMinor,
        recordedAt,
        source,
      };

      const entry: AllowanceEntry = decline === undefined ? snapshot : { ...snapshot, decline };
      balanceMinor += amountMinor;

      if (!Number.isSafeInteger(balanceMinor)) return yield* new Conflict({ id: member.memberId });

      yield* sql`INSERT INTO ${entries}
        (id, member_id, member_incarnation, amount_minor, recorded_at_ms, earning_id, reverses_id, data)
        VALUES (${entry.id}, ${entry.memberId}, ${entry.memberIncarnation}, ${amountMinor}, ${at},
          ${earningId ?? null}, ${reversesId ?? null}, ${JSON.stringify(entry)})`;
      result.push(entry);
    }

    yield* sql`UPDATE ${accounts} SET ledger_version = ${requestId}
      WHERE incarnation = ${member.memberIncarnation}`;

    return { requestId, entries: result, balanceMinor };
  });

  const replay = (
    kind: string,
    payload: Posting,
    action: Effect.Effect<AllowanceReceipt, Conflict | NotFound | SqlError.SqlError>,
  ) =>
    transact(
      Effect.gen(function* () {
        const id = payload.requestId;
        const request = JSON.stringify([kind, payload]);

        const [saved] = yield* sql<{ readonly request: string; readonly receipt: string }>`
          SELECT request, receipt FROM ${receipts} WHERE request_id = ${id}
        `;

        if (saved !== undefined) {
          if (saved.request !== request) return yield* new Conflict({ id });

          return decodeReceipt(saved.receipt);
        }

        const receipt = yield* action;
        yield* sql`INSERT INTO ${receipts} (request_id, request, receipt)
          VALUES (${id}, ${request}, ${JSON.stringify(receipt)})`;
        yield* notify;

        return receipt;
      }),
    ).pipe(Effect.catchTag("SqlError", databaseUnavailable));

  const resolveEarnings = (payload: typeof AllowanceApproval.Type | typeof AllowanceDecline.Type) =>
    replay(
      "reason" in payload ? "decline" : "approve",
      payload,
      Effect.gen(function* () {
        const current = yield* readAccount(payload.memberId);
        const available = yield* candidates(current);
        const byId = new Map(available.map((candidate) => [candidate.id, candidate]));
        const drafts: PendingEntry[] = [];

        for (const selected of payload.selections) {
          const candidate = byId.get(selected.id);

          if (candidate?.version !== selected.version)
            return yield* new Conflict({ id: selected.id });
          byId.delete(candidate.id);

          const earning = {
            id: SecureRandom.uuidV4Unsafe(),
            earningId: candidate.id,
            amountMinor: candidate.amountMinor,
            source: candidate.source,
          };

          if ("reason" in payload) {
            const decline = { reason: payload.reason, earningEntryId: earning.id };
            drafts.push(
              { ...earning, decline },
              {
                decline,
                amountMinor: -earning.amountMinor,
                reversesId: earning.id,
                source: AllowanceCorrectionSource.make({
                  entryId: earning.id,
                  reason: payload.reason,
                }),
              },
            );
          } else {
            drafts.push(earning);
          }
        }

        return yield* post(
          payload.requestId,
          current.account,
          current.account.balanceMinor,
          drafts,
        );
      }),
    );

  const settle = (payload: typeof AllowancePayment.Type | typeof AllowanceCreditClearance.Type) =>
    replay(
      "reason" in payload ? "clearCredit" : "markPaid",
      payload,
      Effect.gen(function* () {
        const { account } = yield* readAccount(payload.memberId);

        if (
          account.balanceVersion !== payload.balanceVersion ||
          account.balanceMinor !==
            ("reason" in payload ? -payload.amountMinor : payload.amountMinor)
        ) {
          return yield* new Conflict({ id: payload.memberId });
        }

        return yield* post(payload.requestId, account, account.balanceMinor, [
          "reason" in payload
            ? {
                amountMinor: payload.amountMinor,
                source: AllowanceCreditClearanceSource.make({ reason: payload.reason }),
              }
            : { amountMinor: -payload.amountMinor, source: AllowancePaymentSource.make({}) },
        ]);
      }),
    );

  const correct = (payload: typeof AllowanceCorrection.Type) =>
    replay(
      "correct",
      payload,
      Effect.gen(function* () {
        const [row] = yield* sql<{ readonly data: string }>`
        SELECT data FROM ${entries} WHERE id = ${payload.entryId}
      `;

        if (row === undefined) return yield* new NotFound({ id: payload.entryId });
        const original = decodeEntry(row.data);
        const [reversed] = yield* sql`SELECT id FROM ${entries} WHERE reverses_id = ${original.id}`;

        if (reversed !== undefined) return yield* new Conflict({ id: payload.entryId });
        const { account } = yield* readAccount(original.memberId);

        if (account.memberIncarnation !== original.memberIncarnation) {
          return yield* new Conflict({ id: payload.entryId });
        }

        return yield* post(payload.requestId, account, account.balanceMinor, [
          {
            amountMinor: -original.amountMinor,
            source: AllowanceCorrectionSource.make({
              entryId: original.id,
              reason: payload.reason,
            }),
            reversesId: original.id,
          },
        ]);
      }),
    );

  return {
    list: () => transact(list()).pipe(Effect.catchTag("SqlError", databaseUnavailable)),
    review,
    history: (id?: string) => history(id).pipe(Effect.catchTag("SqlError", databaseUnavailable)),
    setWeekly,
    setChore,
    approve: resolveEarnings,
    decline: resolveEarnings,
    markPaid: settle,
    clearCredit: settle,
    correct,
  };
});

export class AllowancesStore extends Context.Service<
  AllowancesStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/AllowancesStore") {
  static readonly layer = Layer.effect(this, make);
}
