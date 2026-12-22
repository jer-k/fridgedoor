import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  AllowanceCreditClearanceSource,
  AllowanceCorrectionSource,
  WeeklyAllowanceSource,
} from "@fridgedoor/domain/allowances";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { AllowanceReviewRequired } from "@fridgedoor/domain/shared";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Predicate, Result, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter, HttpClient, HttpClientRequest } from "effect/http";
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

const server = (url: string, clock: Clock.Clock) =>
  HttpRouter.serve(
    apiLayer(
      SyncScheduler.layer({
        concurrency: 2,
        start: () => Effect.void,
        reschedule: () => Effect.void,
      }),
    ).pipe(Layer.provide(Layer.succeed(Clock.Clock, clock))),
    {
      disableListenLog: true,
      disableLogger: true,
      middleware: Effect.provideService(Clock.Clock, clock),
    },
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

const confirm = () => ({ requestId: SecureRandom.uuidV4Unsafe(), confirmed: true }) as const;

const priorMigrations = Migrator.make({})({
  loader: Migrator.fromRecord(
    Object.fromEntries(Object.entries(migrations).filter(([key]) => Number.parseInt(key, 10) < 32)),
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
      const clock = yield* TestClock.make();
      yield* seedMember.pipe(Effect.provide(clientLayer(url)), Effect.scoped);

      const { payment, paid } = yield* Effect.gen(function* () {
        const { allowances, householdTimeZone } = yield* client;
        yield* clock.setTime(Date.parse("2030-01-06T23:59:59Z"));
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

        yield* clock.setTime(Date.parse("2030-01-13T23:59:59Z"));
        assert.deepEqual((yield* allowances.review({ params })).candidates, []);
        yield* clock.setTime(Date.parse("2030-01-14T00:00:00Z"));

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

        const http = yield* HttpClient.HttpClient;
        assert.equal((yield* http.get("/api/allowances")).headers["cache-control"], "no-store");

        for (const payload of [
          { ...approval, confirmed: false },
          { ...approval, reason: "Decline instead" },
        ]) {
          const denied = yield* http.execute(
            HttpClientRequest.post("/api/allowance-approvals").pipe(
              HttpClientRequest.bodyJsonUnsafe(payload),
            ),
          );

          assert.equal(denied.status, 400);
        }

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
      }).pipe(Effect.provide(server(url, clock)), Effect.scoped);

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

        yield* clock.setTime(Date.parse("2030-01-28T00:00:00Z"));
        const { candidates } = yield* allowances.review({ params });
        assert.deepEqual(
          candidates.map((entry) => entry.amountMinor),
          [550, 825],
        );
      }).pipe(Effect.provide(server(url, clock)), Effect.scoped);
    }),
  );

  it.effect(
    "declines a DST-short week, restores it and reverses the tip without reoffering it",
    () =>
      Effect.gen(function* () {
        const url = yield* database;
        const clock = yield* TestClock.make();
        yield* Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO ${sql(membersTable)} (id,name,colour,version)
            VALUES ('ada','Ada','blue','old-writer')`;
        }).pipe(Effect.provide(layerUrl(url)), Effect.scoped);
        yield* Effect.gen(function* () {
          const { allowances, members, householdTimeZone } = yield* client;
          const remove = members.remove({ params, query: { version: "old-writer" } });
          yield* clock.setTime(Date.parse("2026-03-02T07:59:59Z"));
          yield* householdTimeZone.update({
            payload: { timeZone: "America/Los_Angeles", version: 0 },
          });
          const [before] = (yield* allowances.list()).accounts;
          assert.isDefined(before);

          const saved = yield* allowances.setWeekly({
            params,
            payload: { version: before.weekly.version, amountMinor: 525 },
          });

          assert.equal(saved.weekly.nextPayableFrom, "2026-03-09");
          yield* clock.setTime(Date.parse("2026-03-09T06:59:59Z"));
          const during = yield* allowances.review({ params });
          assert.deepEqual(during.candidates, []);
          yield* allowances.setWeekly({
            params,
            payload: { version: during.account.weekly.version, amountMinor: 0 },
          });
          yield* clock.setTime(Date.parse("2026-03-09T07:00:00Z"));
          const [week] = (yield* allowances.review({ params })).candidates;
          assert.isDefined(week);
          assert.equal((yield* Effect.flip(remove))._tag, "AllowanceReviewRequired");

          const decision = {
            ...confirm(),
            memberId: member.id,
            selections: [{ id: week.id, version: week.version }],
            reason: "Already included in the family trip",
          };

          const decline = allowances.decline({ payload: decision });

          const [first, retry] = yield* Effect.all([decline, decline], {
            concurrency: "unbounded",
          });

          assert.deepEqual(retry, first);
          assert.equal(first.balanceMinor, 0);
          const [earning, offset] = first.entries;
          assert.isDefined(earning);
          assert.isDefined(offset);
          assert.deepEqual(earning.source, week.source);
          assert.equal(earning.amountMinor, 525);
          assert.equal(offset.amountMinor, -525);
          const metadata = { earningEntryId: earning.id, reason: decision.reason };
          assert.deepEqual(earning.decline, metadata);
          assert.deepEqual(offset.decline, metadata);
          assert.deepEqual(
            offset.source,
            AllowanceCorrectionSource.make({
              entryId: earning.id,
              reason: decision.reason,
            }),
          );
          assert.equal(
            (yield* Effect.flip(
              allowances.approve({
                payload: { ...confirm(), memberId: member.id, selections: decision.selections },
              }),
            ))._tag,
            "Conflict",
          );

          const restore = allowances.correct({
            payload: { ...confirm(), entryId: offset.id, reason: "Trip cancelled" },
          });

          const restored = yield* restore;
          assert.equal(restored.balanceMinor, 525);
          const [tip] = restored.entries;
          assert.isDefined(tip);

          const reverse = allowances.correct({
            payload: { ...confirm(), entryId: tip.id, reason: "Trip happened" },
          });

          const reversed = yield* reverse;
          assert.equal(reversed.balanceMinor, 0);
          assert.deepEqual(yield* restore, restored);
          yield* clock.setTime(Date.parse("2026-03-23T07:00:00Z"));
          assert.deepEqual((yield* allowances.review({ params })).candidates, []);
          assert.sameDeepMembers(
            [...(yield* allowances.history({ query: params })).entries],
            [...first.entries, ...restored.entries, ...reversed.entries],
          );
          const [last] = reversed.entries;
          assert.isDefined(last);

          const [deletion, reopen] = yield* Effect.all(
            [
              Effect.result(remove),
              Effect.result(
                allowances.correct({
                  payload: { ...confirm(), entryId: last.id, reason: "Reconsider" },
                }),
              ),
            ],
            { concurrency: "unbounded" },
          );

          if (Result.isSuccess(deletion)) {
            assert.isTrue(
              Result.isFailure(reopen) && Predicate.isTagged(reopen.failure, "NotFound"),
            );
          } else {
            assert.equal(deletion.failure._tag, "AllowanceReviewRequired");
            assert.isTrue(Result.isSuccess(reopen) && reopen.success.balanceMinor === 525);
          }

          assert.deepEqual(yield* decline, first);
        }).pipe(Effect.provide(server(url, clock)), Effect.scoped);
      }),
  );

  it.effect("shows assignees in order and rejects bonus edits after a member rename", () =>
    Effect.gen(function* () {
      const url = yield* database;
      const clock = yield* TestClock.make();
      yield* Effect.gen(function* () {
        const { allowances, members, tasks } = yield* client;
        const person = yield* members.create({ payload: member });
        yield* members.create({ payload: { ...member, id: "sam", name: "Sam" } });
        const taskId = "plants";
        yield* tasks.create({
          payload: {
            id: taskId,
            title: "Water plants",
            assignees: ["sam", member.id],
            completion: "each",
            partsOfDay: ["morning", "evening"],
            schedule: OnceSchedule.make({}),
            position: 0,
          },
        });
        const [chore] = (yield* allowances.list()).chores;
        assert.isDefined(chore);
        assert.deepEqual(chore.assigneeNames, ["Sam", "Ada"]);
        assert.deepEqual(chore.partsOfDay, ["morning", "evening"]);
        yield* members.update({ params, payload: { ...person, name: "Avery" } });

        const rejected = yield* Effect.flip(
          allowances.setChore({
            params: { taskId },
            payload: { amountMinor: 250, version: chore.version },
          }),
        );

        assert.equal(rejected._tag, "Conflict");
        const [current] = (yield* allowances.list()).chores;
        assert.isDefined(current);
        assert.deepEqual(current.assigneeNames, ["Sam", "Avery"]);
        assert.equal(current.amountMinor, 0);
      }).pipe(Effect.provide(server(url, clock)), Effect.scoped);
    }),
  );

  it.effect("guards bonus review, races, corrections and reused identifiers", () =>
    Effect.gen(function* () {
      const url = yield* database;
      const clock = yield* TestClock.make();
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
        assert.deepEqual(chore.assigneeNames, [member.name]);
        assert.deepEqual(chore.partsOfDay, []);
        const rule = yield* bonus(225, chore.version);
        yield* done();

        const first = (yield* allowances.review({ params })).candidates[0];
        assert.isDefined(first);
        const removePerson = members.remove({ params, query: { version: person.version } });
        const removeTask = tasks.remove({ params: { taskId }, query: { version: task.version } });
        assert.equal((yield* Effect.flip(removePerson))._tag, "AllowanceReviewRequired");
        assert.equal((yield* Effect.flip(removeTask))._tag, "AllowanceReviewRequired");
        const expected = new AllowanceReviewRequired({ id: taskId, memberId: member.id });

        const response = yield* (yield* HttpClient.HttpClient).execute(
          HttpClientRequest.put(`/api/allowance-chores/${taskId}`).pipe(
            HttpClientRequest.bodyJsonUnsafe({ amountMinor: 0, version: rule.version }),
          ),
        );

        assert.equal(response.status, 409);
        assert.deepEqual(
          yield* response.json,
          Schema.encodeSync(AllowanceReviewRequired)(expected),
        );
        assert.deepEqual(yield* bonus(0, rule.version).pipe(Effect.flip), expected);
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

        assert.equal((yield* Effect.flip(removePerson))._tag, "AllowanceReviewRequired");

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
        assert.equal((yield* Effect.flip(removePerson))._tag, "AllowanceReviewRequired");

        const clear = {
          ...confirm(),
          memberId: member.id,
          amountMinor: 225,
          balanceVersion: (yield* allowances.review({ params })).account.balanceVersion,
          reason: "Household waived credit",
        };

        const [payment] = entries.filter((entry) => Predicate.isTagged(entry.source, "Payment"));
        assert.isDefined(payment);

        const restored = yield* allowances.correct({
          payload: { ...confirm(), entryId: payment.id, reason: "Check payment" },
        });

        assert.equal(restored.balanceMinor, 0);
        const [restoration] = restored.entries;
        assert.isDefined(restoration);

        const reinstated = yield* allowances.correct({
          payload: { ...confirm(), entryId: restoration.id, reason: "Payment verified" },
        });

        assert.equal(reinstated.balanceMinor, -225);
        assert.equal(
          (yield* Effect.flip(allowances.clearCredit({ payload: clear })))._tag,
          "Conflict",
        );

        const request = {
          ...clear,
          ...confirm(),
          balanceVersion: (yield* allowances.review({ params })).account.balanceVersion,
        };

        const cleared = yield* allowances.clearCredit({ payload: request });
        assert.equal(cleared.balanceMinor, 0);
        const [adjustment] = cleared.entries;
        assert.isDefined(adjustment);
        assert.deepEqual(
          adjustment.source,
          AllowanceCreditClearanceSource.make({ reason: request.reason }),
        );
        const reverse = { ...confirm(), entryId: adjustment.id, reason: "Reopen credit" };
        yield* removePerson;
        assert.equal(
          (yield* Effect.flip(allowances.correct({ payload: reverse })))._tag,
          "NotFound",
        );
        assert.deepEqual(yield* allowances.clearCredit({ payload: request }), cleared);
        yield* members.create({ payload: { ...member, name: "New Ada" } });
        assert.equal(
          (yield* Effect.flip(allowances.correct({ payload: reverse })))._tag,
          "Conflict",
        );
        assert.deepEqual(yield* allowances.correct({ payload: correction }), corrected);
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
      }).pipe(Effect.provide(server(url, clock)), Effect.scoped);
    }),
  );
  it.effect(
    "pins identical bonuses to their board times and reverses only the selected paid earning",
    () =>
      Effect.gen(function* () {
        const url = yield* database;
        const clock = yield* TestClock.make();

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
            yield* clock.setTime(Date.parse(at));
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
        }).pipe(Effect.provide(server(url, clock)), Effect.scoped);
      }),
  );

  it.effect("serializes a reviewed payment against a second weekly approval", () =>
    Effect.gen(function* () {
      const url = yield* database;
      const clock = yield* TestClock.make();

      yield* Effect.gen(function* () {
        const { allowances, members } = yield* client;
        yield* members.create({ payload: member });
        yield* clock.setTime(Date.parse("2030-01-06T23:59:59Z"));
        const { account } = yield* allowances.review({ params });
        yield* allowances.setWeekly({
          params,
          payload: { amountMinor: 501, version: account.weekly.version },
        });
        yield* clock.setTime(Date.parse("2030-01-21T00:00:00Z"));
        const { candidates } = yield* allowances.review({ params });
        const [one, two] = candidates;
        assert.isDefined(one);
        assert.isDefined(two);

        const approval = ({ id, version }: typeof one) =>
          allowances.approve({
            payload: { ...confirm(), memberId: member.id, selections: [{ id, version }] },
          });

        yield* approval(one);
        const current = yield* allowances.review({ params });

        const pay = allowances.markPaid({
          payload: {
            ...confirm(),
            amountMinor: 501,
            memberId: member.id,
            balanceVersion: current.account.balanceVersion,
          },
        });

        const [payment, posted] = yield* Effect.all([pay.pipe(Effect.result), approval(two)], {
          concurrency: "unbounded",
        });

        const updated = yield* allowances.review({ params });
        assert.deepEqual(updated.candidates, []);

        if (Result.isSuccess(payment)) {
          assert.equal(payment.success.balanceMinor, 0);
          assert.deepEqual(yield* pay, payment.success);
          assert.equal(posted.balanceMinor, 501);
        } else {
          assert.equal(payment.failure._tag, "Conflict");
          assert.equal(posted.balanceMinor, 1002);
        }

        assert.equal(updated.account.balanceMinor, posted.balanceMinor);
      }).pipe(Effect.provide(server(url, clock)), Effect.scoped);
    }),
  );
});
