import { assert, describe, layer } from "@effect/vitest";
import { calendar } from "@fridgedoor/calendar/testing";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { Effect, Ref, Result } from "effect";
import { SqlClient } from "effect/sql";
import { allowanceAccountsTable, allowanceEntriesTable } from "../../src/allowances/migration.ts";
import { HouseholdTimeZoneStore } from "../../src/household-time-zone/store.ts";
import { taskCompletionsTable } from "../../src/migrations/index.ts";
import { overlap } from "../allowances/allowances-fixture.ts";
import { client, databases, member, params, Publications, snapshot } from "./household-fixture.ts";

const completion = {
  taskId: "plants",
  occurrenceKey: "once",
  partOfDay: null,
  status: "done",
} as const;

const task = {
  id: completion.taskId,
  title: "Water the plants",
  assignees: [],
  partsOfDay: [],
  completion: "any",
  schedule: OnceSchedule.make({}),
  position: 0,
} as const;

describe.each(databases)("Household HTTP replay on $dialect", ({ server }) => {
  layer(server, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("accepts one writer from a reviewed member version", () =>
      Effect.gen(function* () {
        const { members } = yield* client;
        const created = yield* members.create({ payload: member });

        const edit = (name: string, version: string) =>
          members.update({ params, payload: { ...member, name, version } });

        const remove = (version: string) => members.remove({ params, query: { version } });

        const [first, second] = yield* Effect.all(
          [
            edit("A", created.version).pipe(Effect.result),
            edit("B", created.version).pipe(Effect.result),
          ],
          { concurrency: 2 },
        );

        const [winner, loser] = Result.isSuccess(first) ? [first, second] : [second, first];
        assert(Result.isSuccess(winner));
        assert(Result.isFailure(loser));
        assert.equal(loser.failure._tag, "Conflict");
        assert.deepEqual(yield* members.get({ params }), winner.success);

        const results = yield* Effect.all(
          [
            remove(winner.success.version).pipe(Effect.result),
            edit("C", winner.success.version).pipe(Effect.result),
          ],
          { concurrency: 2 },
        );

        if (Result.isSuccess(results[0])) {
          assert(Result.isFailure(results[1]));
          assert.equal(results[1].failure._tag, "NotFound");
          assert.deepEqual(yield* members.list(), []);
        } else {
          assert.equal(results[0].failure._tag, "Conflict");
          assert(Result.isSuccess(results[1]));
          assert.deepEqual(yield* members.list(), [results[1].success]);
        }
      }),
    );

    it.effect("rolls back a create when the allowance account insert fails", () =>
      Effect.gen(function* () {
        const { members } = yield* client;
        const sql = yield* SqlClient.SqlClient;
        const publications = yield* Publications;
        const accounts = sql(allowanceAccountsTable);
        yield* sql.onDialectOrElse({
          pg: () => sql`ALTER TABLE ${accounts} ADD CHECK (member_id <> 'ada')`.pipe(Effect.asVoid),
          orElse: () =>
            sql`CREATE TRIGGER refuse_account BEFORE INSERT ON ${accounts}
              WHEN NEW.member_id = 'ada' BEGIN SELECT RAISE(ABORT, 'refuse account'); END`.pipe(
              Effect.asVoid,
            ),
        });

        const response = yield* members.create({ payload: member, responseMode: "response-only" });
        assert.equal(response.status, 500);
        assert.deepEqual(yield* snapshot, { members: [], rewards: [], allowances: [] });
        assert.deepEqual(yield* Ref.get(publications), []);
      }),
    );

    it.effect("preserves the member and owned records when removal is refused", () =>
      Effect.gen(function* () {
        const { members, calendars } = yield* client;
        const sql = yield* SqlClient.SqlClient;
        const publications = yield* Publications;
        const person = yield* members.create({ payload: member });

        const owned = yield* calendars.create({
          payload: { value: calendar({ id: "plans" }), source: "local", ownerId: member.id },
        });

        const remove = members.remove({ params, query: { version: person.version } });
        const before = yield* snapshot;
        const beforeCalendar = yield* Ref.get(publications);
        assert.equal((yield* Effect.flip(remove))._tag, "Conflict");
        assert.deepEqual(yield* snapshot, before);
        assert.deepEqual(yield* calendars.get({ params: { calendarId: "plans" } }), owned);
        assert.deepEqual(yield* Ref.get(publications), beforeCalendar);
        yield* calendars.remove({
          params: { calendarId: "plans" },
          query: { version: owned.version },
        });

        const [account] = before.allowances;
        assert.isDefined(account);
        const entries = sql(allowanceEntriesTable);
        yield* sql`INSERT INTO ${entries} (id, member_id, member_incarnation, amount_minor, recorded_at_ms, data)
          VALUES ('credit', ${member.id}, ${account.incarnation}, 50, 0, '{}')`;
        const ledger = yield* sql`SELECT * FROM ${entries}`;
        const beforeAllowance = yield* Ref.get(publications);
        assert.equal((yield* Effect.flip(remove))._tag, "AllowanceReviewRequired");
        assert.deepEqual(yield* snapshot, before);
        assert.deepEqual(yield* sql`SELECT * FROM ${entries}`, ledger);
        assert.deepEqual(yield* Ref.get(publications), beforeAllowance);
      }),
    );

    it.effect("publishes each committed member write with its committed state", () =>
      Effect.gen(function* () {
        const { members } = yield* client;
        const events = yield* Publications;
        const first = yield* members.create({ payload: member });
        assert.equal(
          (yield* members.create({ payload: member }).pipe(Effect.flip))._tag,
          "Conflict",
        );
        const next = yield* members.update({ params, payload: { ...first, name: "Adeline" } });
        assert.equal(
          (yield* members.remove({ params, query: { version: first.version } }).pipe(Effect.flip))
            ._tag,
          "Conflict",
        );
        yield* members.remove({ params, query: { version: next.version } });
        assert.deepEqual(yield* Ref.get(events), [[first], [next], []]);
      }),
    );

    it.effect("accepts one of two competing time zone updates", () =>
      Effect.gen(function* () {
        const { householdTimeZone } = yield* client;
        const events = yield* Publications;

        const results = yield* Effect.all(
          ["UTC", "Asia/Tokyo"].map((timeZone) =>
            householdTimeZone.update({ payload: { timeZone, version: 0 } }).pipe(Effect.result),
          ),
          { concurrency: 2 },
        );

        const [winner] = results.filter(Result.isSuccess);
        const [loser] = results.filter(Result.isFailure);
        assert.isDefined(winner);
        assert.isDefined(loser);
        assert.equal(loser.failure._tag, "Conflict");
        assert.equal(winner.success.version, 1);
        assert.deepEqual(yield* householdTimeZone.get(), winner.success);
        assert.lengthOf(yield* Ref.get(events), 1);
      }),
    );

    it.effect("orders an HTTP zone save and task completion against one setting", () =>
      Effect.gen(function* () {
        const { householdTimeZone, tasks } = yield* client;
        const sql = yield* SqlClient.SqlClient;

        yield* householdTimeZone.update({ payload: { timeZone: "UTC", version: 0 } });
        yield* tasks.create({ payload: task });

        const [changed, completed] = yield* Effect.all(
          [
            householdTimeZone.update({ payload: { timeZone: "Asia/Tokyo", version: 1 } }),
            tasks.complete({ query: { timeZone: "UTC" }, payload: completion }).pipe(Effect.result),
          ],
          { concurrency: 2 },
        );

        assert.deepEqual(yield* householdTimeZone.get(), changed);
        const rows = yield* sql`SELECT * FROM ${sql(taskCompletionsTable)}`;

        if (Result.isFailure(completed)) {
          assert.equal(completed.failure._tag, "HouseholdTimeZoneMismatch");
          assert.isEmpty(rows);
        } else {
          assert.deepEqual(completed.success, completion);
          assert.lengthOf(rows, 1);
        }
      }),
    );

    it.effect("checks dependent writes after a competing zone commit and accepts aliases", () =>
      Effect.gen(function* () {
        const { householdTimeZone, tasks } = yield* client;
        const sql = yield* SqlClient.SqlClient;

        const complete = (timeZone: string) =>
          tasks.complete({ query: { timeZone }, payload: completion });

        yield* householdTimeZone.update({ payload: { timeZone: "UTC", version: 0 } });
        yield* tasks.create({ payload: task });

        const [, rejected] = yield* overlap(
          sql,
          (yield* HouseholdTimeZoneStore).update({ timeZone: "Asia/Tokyo", version: 1 }),
          complete("UTC").pipe(Effect.flip),
        );

        assert.equal(rejected._tag, "HouseholdTimeZoneMismatch");
        const completions = sql(taskCompletionsTable);
        assert.deepEqual(yield* sql`SELECT * FROM ${completions}`, []);
        yield* householdTimeZone.update({ payload: { timeZone: "America/New_York", version: 2 } });
        assert.deepEqual(yield* complete("US/Eastern"), completion);
        assert.lengthOf(yield* sql`SELECT * FROM ${completions}`, 1);
      }),
    );
  });
});
