import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { AllowanceCorrectionSource, WeeklyAllowanceSource } from "@fridgedoor/domain/allowances";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Predicate, Result } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { membersTable, migrations } from "../../src/migrations/index.ts";
import { clientLayer, layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const server = (url: string) =>
  HttpRouter.serve(
    apiLayer(SyncScheduler.layer({ start: () => Effect.void, reschedule: () => Effect.void })),
    { disableListenLog: true, disableLogger: true },
  ).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const databaseFile = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-allowances-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(Effect.map((dir) => join(dir, "household.sqlite")));

const client = HttpApiClient.make(FridgedoorApi);

const member = { id: "ada", name: "Ada", colour: "blue" };

const params = { memberId: member.id };

const zone = { timeZone: "UTC" };

const time = (iso: string) => TestClock.setTime(Date.parse(iso));

const confirm = () => ({ requestId: SecureRandom.uuidV4Unsafe(), confirmed: true }) as const;

const priorMigrations = Migrator.make({})({
  loader: Migrator.fromRecord(
    Object.fromEntries(Object.entries(migrations).filter(([key]) => Number.parseInt(key, 10) < 31)),
  ),
  table: "fridgedoor_migrations",
});

const seedMember = Effect.gen(function* () {
  yield* priorMigrations;
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO ${sql(membersTable)} (id, name, colour, version)
    VALUES (${member.id}, ${member.name}, ${member.colour}, 'prior-version')`;
});

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", database: databaseFile },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Allowances HTTP on $dialect", ({ database }) => {
  it.effect("upgrades a household, snapshots closed weeks, and replays payment after restart", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* seedMember.pipe(Effect.provide(clientLayer(url)), Effect.scoped);

      const { payment, paid } = yield* Effect.gen(function* () {
        const { allowances, householdTimeZone } = yield* client;
        yield* time("2030-01-06T23:59:59Z");
        const initial = yield* allowances.review({ params });
        assert.deepEqual(initial.candidates, []);
        assert.equal(initial.account.weekly.timeZone, "UTC");
        assert.equal(initial.account.weekly.nextEffectiveFrom, "2030-01-07");
        assert.equal(initial.account.weekly.nextPayableFrom, "2030-01-14");

        const first = yield* allowances.setWeekly({
          params,
          payload: { amountMinor: 550, version: initial.account.weekly.version },
        });

        assert.equal(first.weekly.effectiveFrom, "2030-01-07");
        yield* householdTimeZone.update({
          payload: { timeZone: "America/Los_Angeles", version: 0 },
        });

        yield* time("2030-01-13T23:59:59Z");
        assert.deepEqual((yield* allowances.review({ params })).candidates, []);
        yield* time("2030-01-14T00:00:00Z");

        const {
          candidates: [week],
        } = yield* allowances.review({ params });

        assert.isDefined(week);

        const rolled = yield* allowances
          .setWeekly({
            params,
            payload: { amountMinor: 600, version: first.weekly.version },
          })
          .pipe(Effect.result);

        assert.isTrue(Result.isFailure(rolled) && Predicate.isTagged(rolled.failure, "Conflict"));
        assert.deepEqual(
          week.source,
          WeeklyAllowanceSource.make({ weekStart: "2030-01-07", timeZone: "UTC" }),
        );

        const approval = {
          ...confirm(),
          memberId: member.id,
          selections: [{ id: week.id, version: week.version }],
        };

        const [one, two] = yield* Effect.all(
          [allowances.approve({ payload: approval }), allowances.approve({ payload: approval })],
          { concurrency: "unbounded" },
        );

        assert.deepEqual(one, two);
        assert.equal(one.balanceMinor, 550);

        const { account } = yield* allowances.review({ params });

        const payment = {
          ...confirm(),
          memberId: member.id,
          balanceVersion: account.balanceVersion,
          amountMinor: 550,
        };

        const paid = yield* allowances.markPaid({ payload: payment });
        assert.equal(paid.balanceMinor, 0);
        assert.equal(paid.entries[0]?.source._tag, "Payment");

        const amended = yield* allowances.setWeekly({
          params,
          payload: { amountMinor: 825, version: account.weekly.version },
        });

        assert.equal(amended.weekly.effectiveFrom, "2030-01-21");
        assert.equal(amended.weekly.timeZone, "UTC");

        const stale = yield* allowances
          .setWeekly({
            params,
            payload: { amountMinor: 900, version: account.weekly.version },
          })
          .pipe(Effect.result);

        assert.isTrue(Result.isFailure(stale) && Predicate.isTagged(stale.failure, "Conflict"));

        return { payment, paid };
      }).pipe(Effect.provide(server(url)), Effect.scoped);

      yield* Effect.gen(function* () {
        const { allowances } = yield* client;
        assert.deepEqual(yield* allowances.markPaid({ payload: payment }), paid);

        const wrong = yield* allowances
          .markPaid({
            payload: { ...payment, amountMinor: 551 },
          })
          .pipe(Effect.result);

        assert.isTrue(Result.isFailure(wrong) && Predicate.isTagged(wrong.failure, "Conflict"));
        const { entries } = yield* allowances.history({ query: {} });
        assert.sameMembers(
          entries.map((entry) => entry.amountMinor),
          [550, -550],
        );

        yield* time("2030-01-28T00:00:00Z");
        const { candidates } = yield* allowances.review({ params });
        assert.deepEqual(
          candidates.map((entry) => entry.amountMinor),
          [550, 825],
        );
      }).pipe(Effect.provide(server(url)), Effect.scoped);
    }),
  );

  it.effect("guards bonus review, races, corrections and reused identifiers", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* Effect.gen(function* () {
        const { allowances, members, tasks, taskRecognition } = yield* client;
        const person = yield* members.create({ payload: member });
        const taskId = "plants";

        const details = {
          id: taskId,
          title: "Water plants",
          assignees: [member.id],
          completion: "each",
          partsOfDay: [],
          schedule: OnceSchedule.make({}),
          position: 0,
        } as const;

        const task = yield* tasks.create({ payload: details });
        const target = { taskId, memberId: member.id, occurrenceKey: "once" };

        const done = () =>
          tasks.complete({ query: zone, payload: { ...target, partOfDay: null, status: "done" } });

        const undo = () => tasks.undo({ query: { ...zone, ...target } });

        const bonus = (amountMinor: number, version: string) =>
          allowances.setChore({
            params: { taskId },
            payload: { amountMinor, version },
          });

        const overview = yield* allowances.list();
        const [chore] = overview.chores;
        assert.isDefined(chore);
        const rule = yield* bonus(225, chore.version);
        yield* done();

        const first = (yield* allowances.review({ params })).candidates[0];
        assert.isDefined(first);
        yield* bonus(375, rule.version);
        yield* undo();
        assert.deepEqual((yield* allowances.review({ params })).candidates, []);
        yield* done();

        const stale = yield* allowances
          .approve({
            payload: {
              ...confirm(),
              memberId: member.id,
              selections: [{ id: first.id, version: first.version }],
            },
          })
          .pipe(Effect.result);

        assert.isTrue(Result.isFailure(stale) && Predicate.isTagged(stale.failure, "Conflict"));

        const next = (yield* allowances.review({ params })).candidates[0];
        assert.isDefined(next);
        assert.equal(next.id, first.id);
        assert.equal(next.amountMinor, 225);

        const attempts = yield* Effect.forEach(
          [confirm(), confirm()],
          (request) =>
            allowances
              .approve({
                payload: {
                  ...request,
                  memberId: member.id,
                  selections: [{ id: next.id, version: next.version }],
                },
              })
              .pipe(Effect.result),
          { concurrency: "unbounded" },
        );

        assert.lengthOf(attempts.filter(Result.isSuccess), 1);
        assert.lengthOf(attempts.filter(Result.isFailure), 1);

        const { account } = yield* allowances.review({ params });

        const pay = {
          ...confirm(),
          memberId: member.id,
          balanceVersion: account.balanceVersion,
          amountMinor: 225,
        };

        yield* allowances.markPaid({ payload: pay });

        const stalePayment = yield* allowances
          .markPaid({
            payload: { ...pay, ...confirm() },
          })
          .pipe(Effect.result);

        assert.isTrue(
          Result.isFailure(stalePayment) && Predicate.isTagged(stalePayment.failure, "Conflict"),
        );

        const { entries } = yield* allowances.history({ query: params });
        const earning = entries.find((entry) => Predicate.isTagged(entry.source, "Chore"));
        assert.isDefined(earning);
        const correction = { ...confirm(), entryId: earning.id, reason: "Bonus recorded in error" };
        const corrected = yield* allowances.correct({ payload: correction });
        assert.equal(corrected.balanceMinor, -225);
        assert.deepEqual(yield* allowances.correct({ payload: correction }), corrected);

        yield* undo();
        yield* done();
        assert.deepEqual((yield* allowances.review({ params })).candidates, []);
        const [star] = yield* taskRecognition.list({ query: { taskId } });
        assert.isNull(star?.starredAt);
        yield* tasks.remove({ params: { taskId }, query: { version: task.version } });
        yield* members.remove({ params, query: { version: person.version } });
        yield* members.create({ payload: { ...member, name: "New Ada" } });
        yield* tasks.create({ payload: { ...details, title: "New plants" } });
        const replacement = (yield* allowances.list()).chores[0];
        assert.isDefined(replacement);
        yield* bonus(375, replacement.version);
        yield* done();
        const fresh = yield* allowances.review({ params });
        assert.equal(fresh.account.balanceMinor, 0);
        assert.notEqual(fresh.account.memberIncarnation, account.memberIncarnation);
        assert.equal(fresh.candidates[0]?.amountMinor, 375);
        assert.notEqual(fresh.candidates[0]?.id, first.id);
        assert.isTrue(
          (yield* allowances.history({ query: params })).entries.every(
            (entry) => entry.memberName === "Ada",
          ),
        );
      }).pipe(Effect.provide(server(url)), Effect.scoped);
    }),
  );
  it.effect(
    "pins identical bonuses to their board times and reverses only the selected paid earning",
    () =>
      Effect.gen(function* () {
        const url = yield* database;

        yield* Effect.gen(function* () {
          const { allowances, members, tasks } = yield* client;
          yield* members.create({ payload: member });

          for (const [id, at, timeZone] of [
            ["plants-front", "2030-01-07T02:15:00Z", "America/Los_Angeles"],
            ["plants-back", "2030-01-07T03:25:00Z", "Pacific/Honolulu"],
          ] as const) {
            yield* tasks.create({
              payload: {
                id,
                title: "Water plants",
                assignees: [member.id],
                completion: "each",
                partsOfDay: [],
                schedule: OnceSchedule.make({}),
                position: 0,
              },
            });
            const rule = (yield* allowances.list()).chores.find((chore) => chore.taskId === id);
            assert.isDefined(rule);
            yield* allowances.setChore({
              params: { taskId: id },
              payload: { amountMinor: 250, version: rule.version },
            });
            yield* time(at);
            yield* tasks.complete({
              query: { timeZone },
              payload: {
                taskId: id,
                occurrenceKey: "once",
                partOfDay: null,
                memberId: member.id,
                status: "done",
              },
            });
          }

          const { candidates } = yield* allowances.review({ params });
          assert.deepEqual(
            candidates.map(
              ({ source }) => Predicate.isTagged(source, "Chore") && source.completionTimeZone,
            ),
            ["America/Los_Angeles", "Pacific/Honolulu"],
          );

          const approved = yield* allowances.approve({
            payload: {
              ...confirm(),
              memberId: member.id,
              selections: candidates.map(({ id, version }) => ({ id, version })),
            },
          });

          assert.equal(approved.balanceMinor, 500);

          const { account } = yield* allowances.review({ params });

          const payment = {
            ...confirm(),
            memberId: member.id,
            balanceVersion: account.balanceVersion,
            amountMinor: 500,
          };

          const paid = yield* allowances.markPaid({ payload: payment });
          assert.equal(paid.balanceMinor, 0);

          const target = approved.entries.find(
            ({ source }) => Predicate.isTagged(source, "Chore") && source.taskId === "plants-back",
          );

          assert.isDefined(target);

          const reversed = yield* allowances.correct({
            payload: { ...confirm(), entryId: target.id, reason: "Duplicate chore" },
          });

          assert.equal(reversed.balanceMinor, -250);
          assert.deepEqual(
            reversed.entries[0]?.source,
            AllowanceCorrectionSource.make({ entryId: target.id, reason: "Duplicate chore" }),
          );
          assert.deepEqual(yield* allowances.markPaid({ payload: payment }), paid);
          assert.equal((yield* allowances.review({ params })).account.balanceMinor, -250);
        }).pipe(Effect.provide(server(url)), Effect.scoped);
      }),
  );
});
