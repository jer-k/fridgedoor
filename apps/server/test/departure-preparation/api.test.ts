import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import {
  calendarTables,
  CalendarStore,
  RemoteInstance,
  RemoteMaster,
} from "@fridgedoor/calendar/sql";
import { calendar, date, event, floating, utc, zoned } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { allocateAppEventUid } from "@fridgedoor/domain/calendar";
import { HouseholdTimeZoneMismatch } from "@fridgedoor/domain/household-time-zone";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import {
  PreparationLink,
  PreparationUnavailable,
  PreparationUnlink,
  type DeparturePreparation,
  type PreparationChange,
  type PreparationChecklist,
  type PreparationCompletion,
  type PreparationTarget,
} from "@fridgedoor/domain/departure-preparation";
import { OnceSchedule, RepeatingSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import {
  Clock,
  Context,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Predicate,
  Ref,
  Result,
  Schedule,
  Stream,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { apiLayer } from "../../src/api.ts";
import {
  departurePreparationTable,
  householdTimeZoneTable,
  membersTable,
  tasksTable,
} from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { googleUrl, ics, makeFakeFeed, vevent } from "../fake-ics-feed.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const client = HttpApiClient.make(FridgedoorApi);

const prefix = "preparation_test_";

const pg = process.env["TEST_DATABASE_URL"];

const databases = [
  { name: "SQLite", layer: layerUrl(":memory:", prefix) },
  ...(pg === undefined
    ? []
    : [
        {
          name: "Postgres",
          layer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), (url) => layerUrl(url, prefix))),
        },
      ]),
];

const zone = { timeZone: "UTC" };

const range = { ...zone, from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z" };

const now = Date.parse("2026-01-01T07:00:00Z");

class ServerTime extends Context.Service<ServerTime, Ref.Ref<number>>()(
  "PreparationTest/ServerTime",
) {}

const ada = { id: "ada", name: "Ada", colour: "blue" };

const sam = { id: "sam", name: "Sam", colour: "green" };

const taskDetails = {
  title: "Pack the bags",
  assignees: [ada.id],
  partsOfDay: ["morning"],
  completion: "each",
  schedule: OnceSchedule.make({}),
  position: 0,
} satisfies TaskDetails;

const params = { calendarId: "home", uid: "appointment" };

const calendarPayload = {
  value: calendar({ id: params.calendarId }),
  ownerId: null,
  source: "local",
} as const;

const appointment = event({ ...params, title: "Appointment", start: utc("2026-01-01T09:00:00Z") });

function available<A extends { readonly _tag: string }>(value: A) {
  if (!Predicate.isTagged(value, "Available"))
    throw new Error(`Expected available preparation: ${JSON.stringify(value)}`);

  // SAFETY: the tag check proves the available branch for either read schema.
  return value as Extract<A, { readonly _tag: "Available" }>;
}

const link = (
  {
    eventVersion,
    travelVersion,
    version,
  }: Pick<
    Extract<typeof DeparturePreparation.Type, { _tag: "Available" }>,
    "eventVersion" | "travelVersion" | "version"
  >,
  target: typeof PreparationTarget.Type,
): typeof PreparationChange.Type => ({
  eventVersion,
  travelVersion,
  version,
  change: PreparationLink.make({ target, ...zone }),
});

const seed = Effect.fnUntraced(function* (details: TaskDetails = taskDetails) {
  const { calendars, events, members, tasks, departurePreparation } = yield* client;

  yield* members.create({ payload: ada });
  yield* members.create({ payload: sam });
  yield* calendars.create({ payload: { ...calendarPayload, ownerId: sam.id } });

  const created = yield* events.create({ params, payload: { event: appointment, overrides: [] } });
  yield* events.setTravel({
    params,
    payload: { eventVersion: created.version, version: null, travelMinutes: 20 },
  });

  const task = yield* tasks.create({ payload: { id: "bags", ...details } });
  const choices = available(yield* departurePreparation.choices({ params, query: zone }));
  const [choice] = choices.choices;

  if (choice === undefined) return yield* Effect.die("Expected a preparation choice");

  return { created, task, choice, choices };
});

const readChecklist = Effect.gen(function* () {
  const { departurePreparation } = yield* client;

  return available(yield* departurePreparation.get({ params }));
});

const linkedChecklist = Effect.fnUntraced(function* (details?: TaskDetails) {
  const { departurePreparation } = yield* client;
  const { choices, choice } = yield* seed(details);
  yield* departurePreparation.change({ params, payload: link(choices, choice.target) });

  return yield* readChecklist;
});

function completionRequest(
  { eventVersion, travelVersion, items }: typeof PreparationChecklist.Type,
  status: typeof PreparationCompletion.Type.status,
) {
  const [item] = items;

  if (item === undefined) throw new Error("Expected a linked slot");

  return {
    params: { ...params, linkId: item.linkId },
    payload: {
      eventVersion,
      travelVersion,
      target: item.target,
      observed: { status: item.status, slotVersion: item.slotVersion },
      status,
      ...zone,
      operationId: SecureRandom.uuidV4Unsafe(),
    } satisfies typeof PreparationCompletion.Type,
  };
}

for (const database of databases) {
  const fake = makeFakeFeed();

  const server = Layer.unwrap(
    Effect.gen(function* () {
      const time = yield* Ref.make(now);
      const live = yield* Clock.Clock;
      const currentTimeNanosUnsafe = () => BigInt(Ref.getUnsafe(time)) * 1_000_000n;

      const clock: Clock.Clock = {
        currentTimeMillis: Ref.get(time),
        currentTimeMillisUnsafe: () => Ref.getUnsafe(time),
        currentTimeNanos: Effect.sync(currentTimeNanosUnsafe),
        currentTimeNanosUnsafe,
        monotonicTimeNanos: live.monotonicTimeNanos,
        monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
        sleep: (duration) => live.sleep(duration),
      };

      return HttpRouter.serve(apiLayer(scheduler), {
        disableListenLog: true,
        disableLogger: true,
        middleware: Effect.provideService(Clock.Clock, clock),
      }).pipe(
        Layer.provide([IcsFeedPolicyLive, fake.layer]),
        Layer.provideMerge(database.layer),
        Layer.provideMerge(NodeHttpServer.layerTest),
        Layer.provideMerge(Layer.succeed(ServerTime, time)),
      );
    }),
  );

  layer(server, { buildPerTest: true, excludeTestServices: true })(database.name, (it) => {
    it.effect("restores a reviewed event and accepts a null checklist on a series", () =>
      Effect.gen(function* () {
        const { events } = yield* client;
        const { created } = yield* seed();

        const replace = (version: string, value: typeof created.value) =>
          events.update({
            params,
            payload: { value, version, reviewedPreparationVersion: null },
          });

        const moved = yield* replace(created.version, {
          event: { ...appointment, start: utc("2026-01-01T10:00:00Z") },
          overrides: [],
        });

        const restored = yield* replace(moved.version, created.value);
        assert.deepEqual(restored.value, created.value);

        const series = yield* replace(restored.version, {
          event: { ...appointment, rrule: { freq: "WEEKLY" } },
          overrides: [],
        });

        assert.deepEqual((yield* replace(series.version, series.value)).value, series.value);
      }),
    );

    it.effect("checks the preparation revision on replacement and undo", () =>
      Effect.gen(function* () {
        const { departurePreparation, events } = yield* client;
        const { created, choices, choice } = yield* seed();

        const moved = {
          value: { event: { ...appointment, start: utc("2026-01-01T10:00:00Z") }, overrides: [] },
          version: created.version,
          reviewedPreparationVersion: choices.version,
        };

        assert.isNull(choices.version);

        const linked = yield* departurePreparation.change({
          params,
          payload: link(choices, choice.target),
        });

        assert.instanceOf(
          yield* events.update({ params, payload: moved }).pipe(Effect.flip),
          Conflict,
        );
        assert.deepEqual(yield* events.get({ params }), created);
        assert.lengthOf((yield* readChecklist).items, 1);

        const saved = yield* events.update({
          params,
          payload: { ...moved, reviewedPreparationVersion: linked.version },
        });

        const next = yield* readChecklist;
        assert.lengthOf(next.items, 0);
        assert.isNull(next.version);

        const undo = {
          value: created.value,
          version: saved.version,
          reviewedPreparationVersion: null,
        };

        yield* departurePreparation.change({ params, payload: link(next, choice.target) });
        assert.instanceOf(
          yield* events.update({ params, payload: undo }).pipe(Effect.flip),
          Conflict,
        );
        assert.deepEqual(yield* events.get({ params }), saved);
        assert.lengthOf((yield* readChecklist).items, 1);
      }),
    );

    it.effect(
      "fences new links and check-offs while preserving exact retries across a zone change",
      () =>
        Effect.gen(function* () {
          const { departurePreparation, householdTimeZone } = yield* client;
          const { choices, choice } = yield* seed();
          const payload = link(choices, choice.target);

          const initial = yield* householdTimeZone.update({
            payload: { timeZone: "America/Los_Angeles", version: 0 },
          });

          assert.instanceOf(
            yield* departurePreparation.change({ params, payload }).pipe(Effect.flip),
            HouseholdTimeZoneMismatch,
          );
          const utcSetting = yield* householdTimeZone.update({ payload: { ...initial, ...zone } });
          const linked = yield* departurePreparation.change({ params, payload });
          const done = completionRequest(yield* readChecklist, "done");
          const completed = yield* departurePreparation.setCompletion(done);
          const undo = completionRequest(yield* readChecklist, "pending");

          yield* householdTimeZone.update({
            payload: { ...utcSetting, timeZone: "America/Los_Angeles" },
          });
          assert.deepEqual(yield* departurePreparation.change({ params, payload }), linked);
          assert.deepEqual(yield* departurePreparation.setCompletion(done), completed);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(undo).pipe(Effect.flip),
            HouseholdTimeZoneMismatch,
          );

          const undone = yield* departurePreparation.setCompletion({
            ...undo,
            payload: { ...undo.payload, timeZone: "America/Los_Angeles" },
          });

          assert.equal(undone.status, "pending");
        }),
    );

    it.effect("accepts links just before leave-by and allows replay and unlink after it", () =>
      Effect.gen(function* () {
        const { departurePreparation } = yield* client;
        const time = yield* ServerTime;
        const { choice, choices } = yield* seed({ ...taskDetails, assignees: [ada.id, sam.id] });

        const other = choices.choices.find(
          ({ target }) => target.memberId !== choice.target.memberId,
        );

        if (other === undefined) return yield* Effect.die("Expected a second preparation choice");

        const initial = available(yield* departurePreparation.get({ params }));
        const cutoff = Date.parse(initial.departure.departureInstant);
        const payload = link(choices, choice.target);
        yield* Ref.set(time, cutoff - 1);
        const linked = yield* departurePreparation.change({ params, payload });
        const before = available(yield* departurePreparation.get({ params }));

        yield* Ref.set(time, cutoff);
        assert.deepEqual(yield* departurePreparation.change({ params, payload }), linked);
        assert.deepEqual(
          yield* departurePreparation
            .change({ params, payload: link(before, other.target) })
            .pipe(Effect.flip),
          new Conflict({ id: params.uid }),
        );
        assert.deepEqual(yield* departurePreparation.get({ params }), {
          ...before,
          canLink: false,
        });

        yield* Ref.set(time, cutoff + 1);
        assert.deepEqual(yield* departurePreparation.change({ params, payload }), linked);
        const unlink = { ...before, change: PreparationUnlink.make({ linkId: linked.linkId }) };
        const removed = yield* departurePreparation.change({ params, payload: unlink });
        assert.deepEqual(yield* departurePreparation.change({ params, payload: unlink }), removed);
        assert.instanceOf(
          yield* departurePreparation.change({ params, payload }).pipe(Effect.flip),
          Conflict,
        );
        assert.deepEqual(available(yield* departurePreparation.get({ params })).items, []);
      }),
    );

    if (database.name === "Postgres") {
      it.effect("reviews the checklist after a competing writer releases the event lock", () =>
        Effect.gen(function* () {
          const { events } = yield* client;
          const sql = yield* SqlClient.SqlClient;
          const names = yield* calendarTables({ tablePrefix: prefix });
          const linked = yield* linkedChecklist();
          const original = yield* events.get({ params });

          const response = yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT uid FROM ${sql(names.events)}
                WHERE calendar_id = ${params.calendarId} AND uid = ${params.uid} FOR UPDATE`;

              const request = yield* events
                .update({
                  params,
                  payload: { ...original, reviewedPreparationVersion: linked.version },
                })
                .pipe(Effect.flip, Effect.forkScoped);

              yield* sql<{ blocked: boolean }>`SELECT EXISTS (
                SELECT 1 FROM pg_locks WHERE NOT granted
                  AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
              ) AS blocked`.pipe(
                Effect.repeat({
                  until: ([row]) => row?.blocked === true,
                  schedule: Schedule.spaced("10 millis"),
                }),
                Effect.timeout("3 seconds"),
              );
              yield* sql`UPDATE ${sql(departurePreparationTable)} SET version = ${SecureRandom.uuidV4Unsafe()}
                WHERE namespace = ${prefix} AND calendar_id = ${params.calendarId} AND uid = ${params.uid}`;

              return request;
            }),
          );

          assert.instanceOf(yield* Fiber.join(response), Conflict);
          assert.deepEqual(yield* events.get({ params }), original);
          assert.notEqual((yield* readChecklist).version, linked.version);
        }),
      );

      for (const status of ["done", "pending"] as const) {
        it.effect(
          `rejects a change to ${status} that crosses leave-by waiting for the zone lock`,
          () =>
            Effect.gen(function* () {
              const { departurePreparation, taskRecognition } = yield* client;
              const time = yield* ServerTime;
              const sql = yield* SqlClient.SqlClient;
              const linked = yield* linkedChecklist();
              const done = completionRequest(linked, "done");

              const completed =
                status === "pending" ? yield* departurePreparation.setCompletion(done) : undefined;

              if (completed !== undefined) {
                const [entry] = yield* taskRecognition.list({ query: {} });
                assert.isDefined(entry);
                yield* taskRecognition.set({ payload: { ...entry!, starred: true } });
              }

              const before = yield* readChecklist;
              const recognition = yield* taskRecognition.list({ query: {} });
              const cutoff = Date.parse(before.departure.departureInstant);
              const write = completionRequest(before, status);

              const response = yield* sql.withTransaction(
                Effect.gen(function* () {
                  yield* sql`UPDATE ${sql(householdTimeZoneTable)}
                  SET time_zone = 'UTC', version = version + 1 WHERE singleton = 1`;
                  yield* Ref.set(time, cutoff - 1);

                  const request = yield* departurePreparation
                    .setCompletion(write)
                    .pipe(Effect.flip, Effect.forkScoped);

                  yield* sql<{ blocked: boolean }>`SELECT EXISTS (
                  SELECT 1 FROM pg_locks WHERE NOT granted
                    AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
                ) AS blocked`.pipe(
                    Effect.repeat({
                      until: ([row]) => row?.blocked === true,
                      schedule: Schedule.spaced("10 millis"),
                    }),
                    Effect.timeout("3 seconds"),
                  );
                  yield* Ref.set(time, cutoff);

                  return request;
                }),
              );

              assert.instanceOf(yield* Fiber.join(response), Conflict);
              assert.deepEqual(yield* readChecklist, { ...before, canLink: false });

              if (completed !== undefined) {
                const { householdTimeZone } = yield* client;
                yield* householdTimeZone.update({
                  payload: { version: 1, timeZone: "Asia/Tokyo" },
                });
                assert.deepEqual(yield* departurePreparation.setCompletion(done), completed);
              }

              assert.deepEqual(yield* taskRecognition.list({ query: {} }), recognition);
            }),
        );
      }

      for (const { name, table, targetKey, offset } of [
        {
          name: "crosses leave-by waiting for the task lock",
          table: tasksTable,
          targetKey: "taskId",
          offset: 1,
        },
        {
          name: "reaches leave-by waiting for the member lock",
          table: membersTable,
          targetKey: "memberId",
          offset: 0,
        },
      ] as const) {
        it.effect(`rejects a new link when it ${name}`, () =>
          Effect.gen(function* () {
            const { departurePreparation } = yield* client;
            const time = yield* ServerTime;
            const sql = yield* SqlClient.SqlClient;
            const { choice, choices } = yield* seed();
            const before = available(yield* departurePreparation.get({ params }));
            const cutoff = Date.parse(before.departure.departureInstant);
            const locked = yield* Deferred.make<number>();
            const release = yield* Deferred.make<void>();

            const holder = yield* sql
              .withTransaction(
                Effect.gen(function* () {
                  const [row] = yield* sql<{ pid: number }>`
                    SELECT pg_backend_pid() AS pid FROM ${sql(table)}
                    WHERE id = ${choice.target[targetKey]} FOR UPDATE
                  `;

                  if (row === undefined)
                    return yield* Effect.die(`Expected to lock the selected ${targetKey}`);

                  yield* Deferred.succeed(locked, row.pid);
                  yield* Deferred.await(release);
                }),
              )
              .pipe(Effect.forkChild);

            const pid = yield* Deferred.await(locked).pipe(Effect.timeout("3 seconds"));
            yield* Ref.set(time, cutoff - 1);

            const request = yield* departurePreparation
              .change({
                params,
                payload: link(choices, choice.target),
                responseMode: "response-only",
              })
              .pipe(Effect.forkChild);

            yield* sql<{ blocked: boolean }>`SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'
                AND ${pid} = ANY(pg_blocking_pids(pg_stat_activity.pid))
            ) AS blocked`.pipe(
              Effect.repeat({ until: ([row]) => row?.blocked === true }),
              Effect.timeout("3 seconds"),
            );

            yield* Ref.set(time, cutoff + offset);
            yield* Deferred.succeed(release, undefined);
            yield* Fiber.join(holder);

            const response = yield* Fiber.join(request);
            assert.equal(response.status, 409);
            const conflict = yield* HttpClientResponse.schemaBodyJson(Conflict)(response);
            assert.equal(conflict.id, params.uid);
            assert.deepEqual(yield* departurePreparation.get({ params }), {
              ...before,
              canLink: false,
            });
          }),
        );
      }
    }

    it.effect(
      "checks off one linked slot, replays only the same operation and undoes its credit",
      () =>
        Effect.gen(function* () {
          const { departurePreparation, tasks, taskRecognition } = yield* client;
          const details = yield* linkedChecklist();
          const first = completionRequest(details, "done");
          const second = completionRequest(details, "done");
          const { target, observed } = first.payload;
          const recognition = () => taskRecognition.list({ query: { taskId: target.taskId } });
          assert.deepEqual(observed, { status: "pending", slotVersion: null });

          const [firstResult, replay, secondResult] = yield* Effect.all(
            [
              departurePreparation.setCompletion(first).pipe(Effect.result),
              departurePreparation.setCompletion(first).pipe(Effect.result),
              departurePreparation.setCompletion(second).pipe(Effect.result),
            ],
            { concurrency: "unbounded" },
          );

          assert.deepEqual(firstResult, replay);
          assert.notEqual(Result.isSuccess(firstResult), Result.isSuccess(secondResult));

          const [complete, success, conflict] = Result.isSuccess(firstResult)
            ? [first, firstResult, secondResult]
            : [second, secondResult, firstResult];

          if (Result.isFailure(conflict)) assert.instanceOf(conflict.failure, Conflict);
          const done = Result.getOrThrow(success);
          assert.equal(done.status, "done");
          assert.isString(done.slotVersion);
          const [entry] = yield* recognition();
          assert.isDefined(entry);
          assert.equal(entry?.completedAt, "2026-01-01T07:00:00Z");
          assert.deepInclude(entry, {
            taskId: target.taskId,
            partOfDay: target.partOfDay,
            memberId: target.memberId,
          });
          assert.lengthOf(yield* recognition(), 1);

          const starred = yield* taskRecognition.set({ payload: { ...entry!, starred: true } });
          yield* tasks.complete({ query: zone, payload: { ...target, status: "done" } });
          assert.deepEqual(yield* departurePreparation.setCompletion(complete), done);
          assert.deepEqual(yield* recognition(), [starred]);

          const [listed] = yield* departurePreparation.list({ query: range });
          assert.isDefined(listed);
          assert.deepInclude(listed?.items[0], done);
          const undo = completionRequest(listed!, "pending");

          assert.instanceOf(
            yield* departurePreparation
              .setCompletion({
                ...undo,
                payload: { ...undo.payload, operationId: complete.payload.operationId },
              })
              .pipe(Effect.flip),
            Conflict,
          );

          const { rewards } = yield* client;
          const memberRewards = () => rewards.getMember({ params: { memberId: target.memberId } });
          const beforeUndo = yield* memberRewards();
          assert.equal(beforeUndo.balance.earned, 1);
          const pending = yield* departurePreparation.setCompletion(undo);
          const afterUndo = yield* memberRewards();
          assert.equal(afterUndo.balance.earned, 0);
          assert.notEqual(beforeUndo.balance.version, afterUndo.balance.version);
          assert.equal(pending.status, "pending");
          assert.notEqual(pending.slotVersion, done.slotVersion);
          assert.deepEqual(yield* departurePreparation.setCompletion(undo), pending);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(complete).pipe(Effect.flip),
            Conflict,
          );
          assert.deepEqual(yield* recognition(), []);
          assert.deepInclude((yield* readChecklist).items[0], pending);
          assert.equal(
            (yield* tasks.occurrences({ query: range })).find(
              ({ taskId }) => taskId === target.taskId,
            )?.slots[0]?.status,
            "pending",
          );
        }),
    );

    it.effect("invalidates ordinary completion retries across preparation check-off and undo", () =>
      Effect.gen(function* () {
        const { departurePreparation, tasks, taskRecognition } = yield* client;
        const checklist = yield* linkedChecklist({ ...taskDetails, partsOfDay: [] });
        const prepDone = completionRequest(checklist, "done");
        const { taskId, memberId, memberVersion } = prepDone.payload.target;
        const target = { taskId, memberId, occurrenceKey: "once" };

        const readGuard = Effect.gen(function* () {
          const occurrences = yield* tasks.occurrences({ query: range });
          const occurrence = occurrences.find((row) => row.taskId === taskId);
          const slot = occurrence?.slots.find((row) => row.memberId === memberId);

          if (occurrence === undefined || slot === undefined)
            return yield* Effect.die("Expected the linked task and slot");

          return {
            taskVersion: occurrence.taskVersion,
            slotVersion: slot.slotVersion,
            actorVersion: memberVersion,
            operationId: SecureRandom.uuidV4Unsafe(),
          };
        });

        const stale = yield* readGuard;

        const staleSkip = tasks.complete({
          query: { ...zone, guard: stale },
          payload: { ...target, partOfDay: null, status: "skipped" },
        });

        yield* departurePreparation.setCompletion(prepDone);
        assert.instanceOf(yield* staleSkip.pipe(Effect.flip), Conflict);

        const guard = yield* readGuard;
        const ordinaryUndo = tasks.undo({ query: { ...zone, ...target, guard } });
        yield* ordinaryUndo;
        yield* ordinaryUndo;
        assert.instanceOf(
          yield* departurePreparation.setCompletion(prepDone).pipe(Effect.flip),
          Conflict,
        );

        yield* departurePreparation.setCompletion(completionRequest(yield* readChecklist, "done"));
        assert.instanceOf(yield* ordinaryUndo.pipe(Effect.flip), Conflict);
        assert.lengthOf(yield* taskRecognition.list({ query: { taskId } }), 1);
      }),
    );

    it.effect(
      "guards both directions through ordinary completion and undo at the same instant",
      () =>
        Effect.gen(function* () {
          const { departurePreparation, tasks, taskRecognition } = yield* client;
          const details = yield* linkedChecklist({ ...taskDetails, partsOfDay: [] });
          const initial = completionRequest(details, "done");
          const { target } = initial.payload;
          const { partOfDay, ...ordinaryTarget } = target;
          const ordinaryUndo = () => tasks.undo({ query: { ...zone, ...ordinaryTarget } });

          const ordinaryDone = () =>
            tasks.complete({ query: zone, payload: { ...target, status: "done" } });

          const recognition = () => taskRecognition.list({ query: { taskId: target.taskId } });

          assert.isNull(partOfDay);
          yield* ordinaryDone();
          const firstDone = yield* readChecklist;
          const firstUndo = completionRequest(firstDone, "pending");
          const [firstCredit] = yield* recognition();
          assert.instanceOf(
            yield* departurePreparation.setCompletion(initial).pipe(Effect.flip),
            Conflict,
          );
          yield* ordinaryUndo();

          const pending = yield* readChecklist;
          assert.equal(pending.items[0]?.status, "pending");
          assert.isString(pending.items[0]?.slotVersion);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(initial).pipe(Effect.flip),
            Conflict,
          );
          yield* ordinaryUndo();
          assert.deepEqual((yield* readChecklist).items, pending.items);

          yield* ordinaryDone();
          const secondDone = yield* readChecklist;
          const [secondCredit] = yield* recognition();
          assert.isDefined(secondCredit);
          assert.equal(secondCredit?.completedAt, firstCredit?.completedAt);
          assert.notEqual(secondCredit?.completionVersion, firstCredit?.completionVersion);
          assert.notEqual(secondDone.items[0]?.slotVersion, firstDone.items[0]?.slotVersion);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(firstUndo).pipe(Effect.flip),
            Conflict,
          );
          assert.deepEqual(yield* recognition(), [secondCredit]);

          yield* tasks.complete({ query: zone, payload: { ...target, status: "skipped" } });
          const skipped = yield* readChecklist;
          assert.equal(skipped.items[0]?.status, "skipped");

          for (const status of ["done", "pending"] as const) {
            const request = completionRequest(skipped, status);
            assert.instanceOf(
              yield* departurePreparation.setCompletion(request).pipe(Effect.flip),
              Conflict,
            );
          }

          assert.deepEqual(yield* recognition(), []);
          assert.deepEqual((yield* readChecklist).items, skipped.items);
        }),
    );

    it.effect("serializes a linked check-off with an ordinary skip", () =>
      Effect.gen(function* () {
        const { departurePreparation, tasks, taskRecognition } = yield* client;
        const request = completionRequest(yield* linkedChecklist(), "done");

        const [check] = yield* Effect.all(
          [
            departurePreparation.setCompletion(request).pipe(Effect.result),
            tasks.complete({
              query: zone,
              payload: { ...request.payload.target, status: "skipped" },
            }),
          ],
          { concurrency: "unbounded" },
        );

        if (Result.isFailure(check)) assert.instanceOf(check.failure, Conflict);

        assert.equal((yield* readChecklist).items[0]?.status, "skipped");
        assert.deepEqual(yield* taskRecognition.list({ query: {} }), []);
        assert.instanceOf(
          yield* departurePreparation.setCompletion(request).pipe(Effect.flip),
          Conflict,
        );
      }),
    );

    it.effect(
      "fences old task versions and removed link IDs even when the same slot is linked again",
      () =>
        Effect.gen(function* () {
          const { departurePreparation, tasks, members, taskRecognition } = yield* client;
          const http = yield* HttpClient.HttpClient;

          const details = yield* linkedChecklist({
            ...taskDetails,
            assignees: [ada.id, sam.id],
            partsOfDay: ["morning", "afternoon"],
          });

          const original = completionRequest(details, "done");
          const { target } = original.payload;

          const path = HttpClientRequest.put(
            `/api/calendars/${params.calendarId}/events/${params.uid}/preparation/${original.params.linkId}/completion`,
          );

          for (const invalid of [
            { ...original.payload, operationId: "invalid" },
            { ...original.payload, observed: { status: "pending" } },
            {
              ...original.payload,
              target: { ...target, occurrenceKey: "instant:2026-01-01T07:00:00Z" },
            },
          ]) {
            const response = yield* http.execute(
              path.pipe(HttpClientRequest.bodyJsonUnsafe(invalid)),
            );

            assert.equal(response.status, 400);
          }

          const otherMember = yield* members.get({ params: { memberId: sam.id } });

          const shared = yield* tasks.create({
            payload: { id: "shared", ...taskDetails, completion: "any" },
          });

          const recurring = yield* tasks.create({
            payload: {
              id: "repeating",
              ...taskDetails,
              schedule: RepeatingSchedule.make({
                start: utc("2026-01-01T07:00:00Z"),
                rrule: { freq: "DAILY" },
              }),
            },
          });

          for (const differentTarget of [
            { ...target, partOfDay: "afternoon" },
            { ...target, memberId: sam.id, memberVersion: otherMember.version },
            { ...target, taskId: shared.id, taskVersion: shared.version },
            { ...target, taskId: recurring.id, taskVersion: recurring.version },
          ] as const) {
            assert.instanceOf(
              yield* departurePreparation
                .setCompletion({
                  ...original,
                  payload: { ...original.payload, target: differentTarget },
                })
                .pipe(Effect.flip),
              Conflict,
            );
          }

          assert.deepEqual((yield* readChecklist).items, details.items);

          yield* tasks.reorder({
            payload: [{ id: target.taskId, version: target.taskVersion, position: 2 }],
          });
          const reordered = yield* readChecklist;
          const current = completionRequest(reordered, "done");
          assert.equal(current.params.linkId, original.params.linkId);
          assert.notEqual(current.payload.target.taskVersion, target.taskVersion);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(original).pipe(Effect.flip),
            Conflict,
          );

          const { linkId } = current.params;

          const removed = yield* departurePreparation.change({
            params,
            payload: { ...reordered, change: PreparationUnlink.make({ linkId }) },
          });

          const replacement = yield* departurePreparation.change({
            params,
            payload: link({ ...reordered, version: removed.version }, current.payload.target),
          });

          assert.notEqual(replacement.linkId, linkId);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(current).pipe(Effect.flip),
            Conflict,
          );
          assert.deepEqual(yield* taskRecognition.list({ query: {} }), []);

          const complete = completionRequest(yield* readChecklist, "done");
          yield* departurePreparation.setCompletion(complete);
          yield* tasks.reorder({
            payload: [
              { id: target.taskId, version: complete.payload.target.taskVersion, position: 3 },
            ],
          });
          assert.instanceOf(
            yield* departurePreparation.setCompletion(complete).pipe(Effect.flip),
            Conflict,
          );
          const undo = completionRequest(yield* readChecklist, "pending");
          assert.equal(undo.params.linkId, replacement.linkId);
          assert.equal((yield* departurePreparation.setCompletion(undo)).status, "pending");
        }),
    );

    it.effect(
      "closes fresh writes at leave-by while allowing the same committed operation to be retried",
      () =>
        Effect.gen(function* () {
          const { departurePreparation } = yield* client;
          const time = yield* ServerTime;
          const details = yield* linkedChecklist();
          const complete = completionRequest(details, "done");
          const cutoff = Date.parse(details.departure.departureInstant);
          yield* Ref.set(time, cutoff - 1);
          const done = yield* departurePreparation.setCompletion(complete);

          yield* Ref.set(time, cutoff);
          const closed = yield* readChecklist;
          assert.isFalse(closed.canLink);
          assert.deepEqual(yield* departurePreparation.setCompletion(complete), done);
          assert.instanceOf(
            yield* departurePreparation
              .setCompletion(completionRequest(closed, "pending"))
              .pipe(Effect.flip),
            Conflict,
          );
        }),
    );

    it.effect(
      "links exactly one slot, exposes range filters, and follows canonical completion and undo",
      () =>
        Effect.gen(function* () {
          const { changes: feed, tasks, departurePreparation } = yield* client;

          const { choice, choices } = yield* seed({
            ...taskDetails,
            assignees: [ada.id, sam.id],
            partsOfDay: ["morning", "afternoon"],
          });

          const { target } = choice;

          yield* tasks.create({
            payload: {
              id: "split",
              ...taskDetails,
              assignees: [ada.id, sam.id],
              partsOfDay: ["morning", "afternoon"],
            },
          });
          yield* tasks.create({ payload: { id: "shared", ...taskDetails, completion: "any" } });
          yield* tasks.create({ payload: { id: "unassigned", ...taskDetails, assignees: [] } });
          yield* tasks.create({
            payload: {
              id: "later",
              ...taskDetails,
              schedule: OnceSchedule.make({ due: utc("2026-01-01T12:00:00Z") }),
            },
          });
          yield* tasks.create({
            payload: {
              id: "repeats",
              ...taskDetails,
              schedule: RepeatingSchedule.make({
                start: utc("2026-01-01T07:00:00Z"),
                rrule: { freq: "DAILY" },
              }),
            },
          });

          const samChoices = available(
            yield* departurePreparation.choices({ params, query: { ...zone, members: [sam.id] } }),
          );

          assert.sameDeepMembers(
            samChoices.choices.map(({ target }) => [
              target.taskId,
              target.partOfDay,
              target.memberId,
            ]),
            [
              ["bags", "morning", "sam"],
              ["split", "morning", "sam"],
            ],
          );
          const all = available(yield* departurePreparation.choices({ params, query: zone }));
          assert.sameDeepMembers(
            all.choices.map(({ target }) => [target.taskId, target.partOfDay, target.memberId]),
            [
              ["bags", "morning", "ada"],
              ["bags", "morning", "sam"],
              ["split", "morning", "ada"],
              ["split", "morning", "sam"],
            ],
          );

          const payload = link(choices, target);
          const changes = yield* feed.stream();

          const observed = yield* changes.pipe(
            Stream.tap((signal) =>
              signal === "ready"
                ? Effect.gen(function* () {
                    const [saved, replay] = yield* Effect.all(
                      [
                        departurePreparation.change({ params, payload }),
                        departurePreparation.change({ params, payload }),
                      ],
                      { concurrency: "unbounded" },
                    );

                    assert.deepEqual(saved, replay);
                  })
                : Effect.void,
            ),
            Stream.take(2),
            Stream.runCollect,
          );

          assert.deepEqual(observed, ["ready", "changed"]);

          const details = available(yield* departurePreparation.get({ params }));
          const [item] = details.items;

          assert.deepEqual(item?.target, target);
          assert.deepEqual(details.progress, { pending: 1, done: 0, skipped: 0 });
          assert.deepEqual(details.departure, {
            ...params,
            title: "Appointment",
            recurrenceKey: "instant:2026-01-01T09:00:00Z",
            startInstant: "2026-01-01T09:00:00Z",
            departureInstant: "2026-01-01T08:40:00Z",
            travelMinutes: 20,
          });
          assert.deepEqual(
            yield* departurePreparation.list({
              query: {
                ...range,
                from: details.departure.departureInstant,
                to: "2026-01-01T08:40:00.000000001Z",
                members: [sam.id],
                assignees: [ada.id],
              },
            }),
            [
              {
                departure: details.departure,
                eventVersion: details.eventVersion,
                travelVersion: details.travelVersion,
                items: details.items,
                progress: details.progress,
              },
            ],
          );

          for (const query of [
            { ...range, to: details.departure.departureInstant },
            { ...range, calendars: ["other"] },
            { ...range, members: [ada.id] },
            { ...range, assignees: [sam.id] },
          ]) {
            assert.deepEqual(yield* departurePreparation.list({ query }), []);
          }

          const completed = {
            taskId: target.taskId,
            occurrenceKey: target.occurrenceKey,
            memberId: target.memberId,
            partOfDay: "morning",
          } as const;

          for (const other of [
            { ...completed, memberId: sam.id },
            { ...completed, partOfDay: "afternoon" as const },
          ]) {
            yield* tasks.complete({ query: zone, payload: { ...other, status: "done" } });
          }

          assert.equal(
            available(yield* departurePreparation.get({ params })).items[0]?.status,
            "pending",
          );

          yield* tasks.complete({
            query: { ...zone, expectedPersonalSlot: ada.id },
            payload: { ...completed, status: "done" },
          });
          assert.equal(
            available(yield* departurePreparation.get({ params })).items[0]?.status,
            "done",
          );

          yield* tasks.undo({ query: { ...zone, ...completed, expectedPersonalSlot: ada.id } });
          assert.equal(
            available(yield* departurePreparation.get({ params })).items[0]?.status,
            "pending",
          );

          yield* tasks.complete({ query: zone, payload: { ...completed, status: "skipped" } });
          const [skipped] = yield* departurePreparation.list({ query: range });
          assert.deepEqual(skipped?.progress, { pending: 0, done: 0, skipped: 1 });

          assert.isDefined(item);

          const unlink = {
            ...details,
            change: PreparationUnlink.make({ linkId: item!.linkId }),
          } as const;

          const removed = yield* departurePreparation.change({ params, payload: unlink });
          assert.deepEqual(
            yield* departurePreparation.change({ params, payload: unlink }),
            removed,
          );
          assert.deepEqual(available(yield* departurePreparation.get({ params })).items, []);
          assert.instanceOf(
            yield* departurePreparation.change({ params, payload }).pipe(Effect.flip),
            Conflict,
          );

          assert.instanceOf(
            yield* departurePreparation
              .change({ params, payload: link({ ...details, version: removed.version }, target) })
              .pipe(Effect.flip),
            Conflict,
          );

          const taskRange = yield* tasks.occurrences({ query: range });
          assert.equal(
            taskRange.find(({ taskId }) => taskId === target.taskId)?.slots[0]?.status,
            "skipped",
          );
          assert.isFalse(
            available(yield* departurePreparation.choices({ params, query: zone })).choices.some(
              ({ target }) => target.taskId === "bags",
            ),
          );
        }),
    );

    it.effect(
      "rejects ambiguous events and protects an exact slot across concurrent departures",
      () =>
        Effect.gen(function* () {
          const { choice, choices } = yield* seed();
          const { events, departurePreparation } = yield* client;
          const zonedParams = { ...params, uid: "zoned" };

          const fixed = yield* events.create({
            params: zonedParams,
            payload: {
              event: {
                ...appointment,
                ...zonedParams,
                start: zoned("2026-01-01T05:00:00", "America/New_York"),
              },
              overrides: [],
            },
          });

          yield* events.setTravel({
            params: zonedParams,
            payload: { eventVersion: fixed.version, version: null, travelMinutes: 20 },
          });

          const zonedChoices = available(
            yield* departurePreparation.choices({ params: zonedParams, query: zone }),
          );

          assert.equal(
            available(yield* departurePreparation.get({ params: zonedParams })).departure
              .startInstant,
            "2026-01-01T10:00:00Z",
          );

          const proposed = link(choices, choice.target);

          const wrongKey = yield* HttpClient.execute(
            HttpClientRequest.put("/api/calendars/home/events/appointment/preparation").pipe(
              HttpClientRequest.bodyJsonUnsafe({
                ...proposed,
                change: {
                  ...PreparationLink.make({ target: choice.target, ...zone }),
                  target: { ...choice.target, occurrenceKey: "yesterday" },
                },
              }),
            ),
          );

          assert.equal(wrongKey.status, 400);

          const attempts = yield* Effect.all(
            [
              departurePreparation
                .change({ params, payload: link(choices, choice.target) })
                .pipe(Effect.result),
              departurePreparation
                .change({ params: zonedParams, payload: link(zonedChoices, choice.target) })
                .pipe(Effect.result),
            ],
            { concurrency: "unbounded" },
          );

          assert.equal(attempts.filter(Result.isSuccess).length, 1);
          assert.instanceOf(attempts.find(Result.isFailure)?.failure, Conflict);

          for (const scenario of [
            { uid: "all-day", start: date("2026-01-01"), reason: "allDay" },
            { uid: "floating", start: floating("2026-01-01T09:00:00"), reason: "floatingTime" },
            {
              uid: "ambiguous",
              start: zoned("2026-11-01T01:30:00", "America/New_York"),
              reason: "ambiguousTime",
            },
            {
              uid: "recurring",
              start: appointment.start,
              reason: "recurring",
              rrule: { freq: "DAILY" },
            },
            { uid: "no-travel", start: appointment.start, reason: "noTravel" },
          ] as const) {
            const { reason, ...fields } = scenario;
            const key = { ...params, uid: fields.uid };

            const saved = yield* events.create({
              params: key,
              payload: { event: { ...appointment, ...fields }, overrides: [] },
            });

            if (reason === "recurring" || reason === "ambiguousTime" || reason === "floatingTime")
              yield* events.setTravel({
                params: key,
                payload: { eventVersion: saved.version, version: null, travelMinutes: 20 },
              });

            assert.deepEqual(
              yield* departurePreparation.get({ params: key }),
              PreparationUnavailable.make({ reason }),
            );
          }

          assert.include(
            (yield* events.departures({ query: range })).map(({ occurrence }) => occurrence.uid),
            "recurring",
          );

          const past = { ...params, uid: "past" };

          const saved = yield* events.create({
            params: past,
            payload: {
              event: { ...appointment, ...past, start: utc("2026-01-01T06:00:00Z") },
              overrides: [],
            },
          });

          yield* events.setTravel({
            params: past,
            payload: { eventVersion: saved.version, version: null, travelMinutes: 20 },
          });
          assert.isFalse(available(yield* departurePreparation.get({ params: past })).canLink);
          assert.deepEqual(
            available(yield* departurePreparation.choices({ params: past, query: zone })).choices,
            [],
          );
        }),
    );

    it.effect("keeps live links on a board reorder and rejects stale task and link writes", () =>
      Effect.gen(function* () {
        const { tasks, departurePreparation } = yield* client;
        const { task, choice, choices } = yield* seed();

        const neighbor = yield* tasks.create({
          payload: {
            ...taskDetails,
            id: "lunch",
            title: "Pack lunch",
            partsOfDay: [],
            position: 1,
          },
        });

        const dragged = yield* tasks.create({
          payload: { ...taskDetails, id: "water", title: "Fill bottle", position: 2 },
        });

        const get = () => departurePreparation.get({ params }).pipe(Effect.map(available));

        const eligible = () =>
          departurePreparation.choices({ params, query: zone }).pipe(Effect.map(available));

        const read = (taskId: string) => tasks.get({ params: { taskId } });
        yield* departurePreparation.change({ params, payload: link(choices, choice.target) });
        const remaining = yield* eligible();
        const lunch = remaining.choices.find(({ target }) => target.taskId === neighbor.id);
        assert.isDefined(lunch);
        const replay = link(remaining, lunch.target);
        yield* departurePreparation.change({ params, payload: replay });
        yield* tasks.complete({
          query: zone,
          payload: {
            taskId: task.id,
            occurrenceKey: "once",
            memberId: ada.id,
            partOfDay: "morning",
            status: "done",
          },
        });
        const before = yield* get();

        const entries = [
          { id: dragged.id, version: dragged.version, position: 0 },
          { id: task.id, version: task.version, position: 1 },
          { id: neighbor.id, version: neighbor.version, position: 2 },
        ];

        yield* tasks.reorder({ payload: entries });
        const bags = yield* read(task.id);
        const moved = yield* read(neighbor.id);
        assert.notEqual(bags.version, task.version);
        assert.notEqual(moved.version, neighbor.version);
        const after = yield* get();
        assert.deepEqual(
          after.items,
          before.items.map((item) => ({
            ...item,
            target: {
              ...item.target,
              taskVersion: item.target.taskId === task.id ? bags.version : moved.version,
            },
          })),
        );
        assert.deepEqual(after.progress, { pending: 1, done: 1, skipped: 0 });
        assert.deepEqual(
          (yield* eligible()).choices.map(({ target }) => target.taskId),
          [dragged.id],
        );
        assert.deepEqual(
          (yield* departurePreparation.list({ query: range }))[0]?.items,
          after.items,
        );
        assert.instanceOf(
          yield* Effect.flip(departurePreparation.change({ params, payload: replay })),
          Conflict,
        );
        assert.instanceOf(yield* Effect.flip(tasks.reorder({ payload: entries })), Conflict);

        yield* tasks.reorder({
          payload: [
            {
              id: moved.id,
              version: moved.version,
              position: 1,
              assignees: moved.assignees,
              partsOfDay: [],
            },
            { id: bags.id, version: bags.version, position: 2, partsOfDay: bags.partsOfDay },
          ],
        });
        const current = yield* get();
        assert.deepEqual(
          current.items.map((item) => item.linkId),
          before.items.map((item) => item.linkId),
        );
        const latest = yield* read(bags.id);
        assert.instanceOf(
          yield* Effect.flip(
            tasks.reorder({
              payload: [
                { id: latest.id, version: latest.version, position: 0 },
                { id: moved.id, version: moved.version, position: 2 },
              ],
            }),
          ),
          Conflict,
        );
        assert.deepEqual(yield* get(), current);
        assert.deepEqual(yield* read(bags.id), latest);
      }),
    );

    it.effect(
      "never revives a link after changing a section or task definition and moving back",
      () =>
        Effect.gen(function* () {
          const { tasks, departurePreparation } = yield* client;
          const { task, choice, choices } = yield* seed();
          const original = link(choices, choice.target);
          const read = () => tasks.get({ params: { taskId: task.id } });
          const details = () => departurePreparation.get({ params }).pipe(Effect.map(available));

          const relink = Effect.fnUntraced(function* () {
            const availableSlots = available(
              yield* departurePreparation.choices({ params, query: zone }),
            );

            const [slot] = availableSlots.choices;
            assert.isDefined(slot);
            yield* departurePreparation.change({
              params,
              payload: link(availableSlots, slot.target),
            });
          });

          yield* departurePreparation.change({ params, payload: original });

          for (const move of [{ assignees: [sam.id] }, { partsOfDay: ["evening"] as const }]) {
            const active = yield* read();
            const previousCompletion = completionRequest(yield* details(), "done");
            yield* tasks.reorder({
              payload: [{ id: task.id, version: active.version, position: 1, ...move }],
            });
            assert.deepEqual((yield* details()).items, []);
            assert.instanceOf(
              yield* departurePreparation.setCompletion(previousCompletion).pipe(Effect.flip),
              Conflict,
            );
            const away = yield* read();
            yield* tasks.reorder({
              payload: [
                {
                  id: task.id,
                  version: away.version,
                  position: 0,
                  assignees: task.assignees,
                  partsOfDay: task.partsOfDay,
                },
              ],
            });
            const back = yield* read();
            yield* tasks.reorder({
              payload: [{ id: task.id, version: back.version, position: 2 }],
            });
            assert.deepEqual((yield* details()).items, []);
            assert.instanceOf(
              yield* Effect.flip(departurePreparation.change({ params, payload: original })),
              Conflict,
            );
            yield* relink();
          }

          const current = yield* read();

          const edited = yield* tasks.update({
            params: { taskId: task.id },
            payload: { ...taskDetails, version: current.version, title: "A different chore" },
          });

          yield* tasks.reorder({
            payload: [{ id: task.id, version: edited.version, position: 3 }],
          });
          assert.deepEqual((yield* details()).items, []);
        }),
    );

    it.effect("distinguishes delayed checklists after restoring a title or travel time", () =>
      Effect.gen(function* () {
        const { events, departurePreparation } = yield* client;
        const { choices, choice, created } = yield* seed();
        yield* departurePreparation.change({ params, payload: link(choices, choice.target) });
        const [linked] = yield* departurePreparation.list({ query: range });
        const [original] = yield* events.departures({ query: range });
        assert.isDefined(linked);
        assert.isDefined(original);
        assert.equal(original.eventVersion, created.version);
        assert.equal(original.travelVersion, choices.travelVersion);
        assert.equal(linked.eventVersion, original.eventVersion);
        assert.equal(linked.travelVersion, original.travelVersion);

        const renamed = yield* events.update({
          params,
          payload: {
            version: created.version,
            value: { event: { ...appointment, title: "Soccer" }, overrides: [] },
          },
        });

        const restored = yield* events.update({
          params,
          payload: { version: renamed.version, value: created.value },
        });

        const [sameTitle] = yield* events.departures({ query: range });
        assert.deepEqual(sameTitle, { ...original, eventVersion: restored.version });
        assert.notEqual(restored.version, linked.eventVersion);
        assert.deepEqual(yield* departurePreparation.list({ query: range }), []);

        const travel = yield* events.getTravel({ params });

        const cleared = yield* events.setTravel({
          params,
          payload: { ...travel, travelMinutes: null },
        });

        const reset = yield* events.setTravel({
          params,
          payload: { ...cleared, travelMinutes: 20 },
        });

        const [sameTime] = yield* events.departures({ query: range });
        assert.deepEqual(sameTime, { ...sameTitle, travelVersion: reset.version });
        assert.notEqual(reset.version, linked.travelVersion);
      }),
    );

    it.effect(
      "fences stale event, travel, task and member identities even when IDs are reused",
      () =>
        Effect.gen(function* () {
          const { calendars, events, tasks, members, departurePreparation } = yield* client;
          const { task, created, choices, choice } = yield* seed();
          const pending = link(choices, choice.target);
          yield* departurePreparation.change({ params, payload: pending });
          const beforeTravel = completionRequest(yield* readChecklist, "done");

          const travel = yield* events.getTravel({ params });

          const cleared = yield* events.setTravel({
            params,
            payload: { ...travel, travelMinutes: null },
          });

          assert.deepEqual(
            yield* departurePreparation.get({ params }),
            PreparationUnavailable.make({ reason: "noTravel" }),
          );
          yield* events.setTravel({
            params,
            payload: { ...cleared, travelMinutes: travel.travelMinutes },
          });
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeTravel).pipe(Effect.flip),
            Conflict,
          );

          const fresh = available(yield* departurePreparation.get({ params }));
          assert.deepEqual(fresh.items, []);
          assert.isNull(fresh.version);
          assert.instanceOf(
            yield* departurePreparation.change({ params, payload: pending }).pipe(Effect.flip),
            Conflict,
          );

          const moved = yield* events.update({
            params,
            payload: {
              ...created,
              value: {
                overrides: [],
                event: { ...appointment, start: utc("2026-01-01T10:00:00Z") },
              },
            },
          });

          assert.instanceOf(
            yield* departurePreparation
              .change({ params, payload: link(fresh, choice.target) })
              .pipe(Effect.flip),
            Conflict,
          );
          const afterMove = available(yield* departurePreparation.get({ params }));
          assert.equal(afterMove.departure.departureInstant, "2026-01-01T09:40:00Z");
          yield* departurePreparation.change({ params, payload: link(afterMove, choice.target) });
          const beforeTaskEdit = completionRequest(yield* readChecklist, "done");

          const changed = yield* tasks.update({
            params: { taskId: task.id },
            payload: { ...taskDetails, version: task.version, partsOfDay: ["evening"] },
          });

          assert.deepEqual(yield* departurePreparation.list({ query: range }), []);
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeTaskEdit).pipe(Effect.flip),
            Conflict,
          );
          yield* tasks.remove({ params: { taskId: task.id }, query: { version: changed.version } });

          const afterTaskRemoval = available(yield* departurePreparation.get({ params }));

          assert.instanceOf(
            yield* departurePreparation
              .change({ params, payload: link(afterTaskRemoval, choice.target) })
              .pipe(Effect.flip),
            Conflict,
          );
          yield* tasks.create({ payload: { ...taskDetails, id: task.id } });
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeTaskEdit).pipe(Effect.flip),
            Conflict,
          );

          const afterTaskReuse = available(
            yield* departurePreparation.choices({ params, query: zone }),
          );

          assert.instanceOf(
            yield* departurePreparation
              .change({ params, payload: link(afterTaskReuse, choice.target) })
              .pipe(Effect.flip),
            Conflict,
          );
          const [replacement] = afterTaskReuse.choices;
          assert.isDefined(replacement);
          yield* departurePreparation.change({
            params,
            payload: link(afterTaskReuse, replacement!.target),
          });
          const beforeMemberRemoval = completionRequest(yield* readChecklist, "done");

          yield* members.remove({
            params: { memberId: ada.id },
            query: { version: choice.target.memberVersion },
          });
          yield* members.create({ payload: ada });
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeMemberRemoval).pipe(Effect.flip),
            Conflict,
          );
          const currentTask = yield* tasks.get({ params: { taskId: task.id } });
          assert.deepEqual(currentTask.assignees, []);
          assert.deepEqual(available(yield* departurePreparation.get({ params })).items, []);
          yield* tasks.update({
            params: { taskId: task.id },
            payload: { ...taskDetails, version: currentTask.version },
          });

          const afterReuse = available(
            yield* departurePreparation.choices({ params, query: zone }),
          );

          const [newChoice] = afterReuse.choices;
          assert.isDefined(newChoice);
          assert.instanceOf(
            yield* departurePreparation
              .change({
                params,
                payload: link(afterReuse, {
                  ...newChoice!.target,
                  memberVersion: choice.target.memberVersion,
                }),
              })
              .pipe(Effect.flip),
            Conflict,
          );
          yield* departurePreparation.change({
            params,
            payload: link(afterReuse, newChoice!.target),
          });
          const beforeCancellation = completionRequest(yield* readChecklist, "done");

          const cancelled = yield* events.update({
            params,
            payload: {
              ...moved,
              value: { overrides: [], event: { ...moved.value.event, status: "cancelled" } },
            },
          });

          assert.deepEqual(
            yield* departurePreparation.get({ params }),
            PreparationUnavailable.make({ reason: "cancelled" }),
          );
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeCancellation).pipe(Effect.flip),
            Conflict,
          );
          yield* events.remove({ params, query: { version: cancelled.version } });
          assert.instanceOf(
            yield* departurePreparation.get({ params }).pipe(Effect.flip),
            NotFound,
          );
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeCancellation).pipe(Effect.flip),
            NotFound,
          );

          const reused = yield* events.create({
            params,
            payload: { event: appointment, overrides: [] },
          });

          yield* events.setTravel({
            params,
            payload: { eventVersion: reused.version, version: null, travelMinutes: 20 },
          });
          assert.instanceOf(
            yield* departurePreparation.setCompletion(beforeCancellation).pipe(Effect.flip),
            Conflict,
          );
          assert.deepEqual(available(yield* departurePreparation.get({ params })).items, []);
          assert.instanceOf(
            yield* departurePreparation.change({ params, payload: pending }).pipe(Effect.flip),
            Conflict,
          );

          const newPlan = available(yield* departurePreparation.choices({ params, query: zone }));
          yield* departurePreparation.change({
            params,
            payload: link(newPlan, newPlan.choices[0]!.target),
          });
          const home = yield* calendars.get({ params });
          yield* calendars.remove({ params, query: { version: home.version } });
          yield* calendars.create({ payload: calendarPayload });

          const readded = yield* events.create({
            params,
            payload: { event: appointment, overrides: [] },
          });

          yield* events.setTravel({
            params,
            payload: { eventVersion: readded.version, version: null, travelMinutes: 20 },
          });
          assert.deepEqual(available(yield* departurePreparation.get({ params })).items, []);
          assert.equal(
            (yield* tasks.get({ params: { taskId: task.id } })).title,
            taskDetails.title,
          );
        }),
    );

    it.effect(
      "keeps recurrence splits independent and drops prep on authoritative snapshot deletion",
      () =>
        Effect.gen(function* () {
          const { calendars, events, tasks, members, departurePreparation } = yield* client;
          const { choices, choice } = yield* seed();
          const series = { ...params, uid: allocateAppEventUid() };

          const initial = yield* events.create({
            params: series,
            payload: { event: { ...appointment, ...series }, overrides: [] },
          });

          yield* events.setTravel({
            params: series,
            payload: { eventVersion: initial.version, version: null, travelMinutes: 20 },
          });
          const oneOff = available(yield* departurePreparation.get({ params: series }));
          yield* departurePreparation.change({
            params: series,
            payload: link(oneOff, choice.target),
          });

          const recurring = yield* events.update({
            params: series,
            payload: {
              ...initial,
              value: { event: { ...initial.value.event, rrule: { freq: "DAILY" } }, overrides: [] },
            },
          });

          yield* events.edit({
            params: series,
            payload: {
              version: recurring.version,
              ...zone,
              edit: {
                scope: "following",
                recurrenceId: utc("2026-01-02T09:00:00Z"),
                patch: { title: "Split" },
                newUid: allocateAppEventUid(),
              },
            },
          });
          assert.deepEqual(yield* departurePreparation.list({ query: range }), []);
          assert.deepEqual(
            yield* departurePreparation.get({ params: series }),
            PreparationUnavailable.make({ reason: "recurring" }),
          );

          const remote = { calendarId: "feed", uid: "remote" };

          const snapshot = (revision: number, ...entries: ReadonlyArray<string>) =>
            fake.replies.set(googleUrl, {
              kind: "snapshot",
              body: ics(...entries),
              etag: `"${revision}"`,
            });

          snapshot(1, vevent(remote.uid, "Synthetic appointment"));
          yield* calendars.create({
            payload: {
              ...calendarPayload,
              value: calendar({ id: remote.calendarId }),
              source: "ics",
              url: googleUrl,
            },
          });
          const imported = yield* events.get({ params: remote });
          yield* events.setTravel({
            params: remote,
            payload: { eventVersion: imported.version, version: null, travelMinutes: 20 },
          });

          const before = fake.requests.length;
          const icsBefore = yield* calendars.exportIcs({ params: remote });

          const plan = available(
            yield* departurePreparation.choices({ params: remote, query: zone }),
          );

          yield* departurePreparation.change({
            params: remote,
            payload: link(plan, plan.choices[0]!.target),
          });
          assert.equal(fake.requests.length, before);
          assert.equal(yield* calendars.exportIcs({ params: remote }), icsBefore);

          snapshot(2, vevent(remote.uid, "Synthetic appointment"));
          yield* calendars.refresh({ params: remote });
          assert.lengthOf(available(yield* departurePreparation.get({ params: remote })).items, 1);

          snapshot(3);
          yield* calendars.refresh({ params: remote });
          assert.instanceOf(
            yield* departurePreparation.get({ params: remote }).pipe(Effect.flip),
            NotFound,
          );

          snapshot(4, vevent(remote.uid, "Synthetic appointment"));
          yield* calendars.refresh({ params: remote });
          const reappeared = yield* events.get({ params: remote });
          yield* events.setTravel({
            params: remote,
            payload: { eventVersion: reappeared.version, version: null, travelMinutes: 20 },
          });
          assert.deepEqual(
            available(yield* departurePreparation.get({ params: remote })).items,
            [],
          );
          assert.instanceOf(
            yield* departurePreparation
              .change({ params: remote, payload: link(plan, plan.choices[0]!.target) })
              .pipe(Effect.flip),
            Conflict,
          );
          assert.equal(
            (yield* members.get({ params: { memberId: ada.id } })).version,
            choice.target.memberVersion,
          );
          assert.equal(
            (yield* tasks.get({ params: { taskId: "bags" } })).version,
            choice.target.taskVersion,
          );
          assert.lengthOf(choices.choices, 1);
        }),
    );

    it.effect(
      "invalidates identical calendar data when the authoritative remote resource is replaced",
      () =>
        Effect.gen(function* () {
          const { events, departurePreparation } = yield* client;
          const store = yield* CalendarStore;
          const { choice } = yield* seed();
          const synthetic = { calendarId: "mirror", uid: "same-uid" };
          yield* store.createCalendar(calendar({ id: synthetic.calendarId }));
          const remoteEvent = { ...appointment, ...synthetic };

          const apply = Effect.fnUntraced(function* (
            id: string,
            seriesId: string,
            entry: typeof RemoteMaster.Type | typeof RemoteInstance.Type,
          ) {
            const current = yield* store.getCalendar(synthetic.calendarId);
            const sync = yield* store.getSyncState(synthetic.calendarId);

            return yield* store.applyRemoteChanges(
              synthetic.calendarId,
              current.version,
              sync?.version ?? null,
              {
                cursor: null,
                etag: null,
                lastModified: null,
                lastSyncAt: null,
                lastError: null,
                failureCount: 0,
                effectiveUrl: null,
              },
              { replace: true, upserts: [{ id, seriesId, entry, etag: null }], removals: [] },
            );
          });

          yield* apply("first-master", "first-master", RemoteMaster.make({ event: remoteEvent }));
          const original = yield* events.get({ params: synthetic });
          yield* events.setTravel({
            params: synthetic,
            payload: { eventVersion: original.version, version: null, travelMinutes: 20 },
          });
          const plan = available(yield* departurePreparation.get({ params: synthetic }));
          yield* departurePreparation.change({
            params: synthetic,
            payload: link(plan, choice.target),
          });

          yield* apply("replacement", "replacement", RemoteMaster.make({ event: remoteEvent }));
          const replacement = yield* events.get({ params: synthetic });
          assert.deepEqual(replacement.value, original.value);
          assert.notEqual(replacement.version, original.version);
          assert.deepEqual(
            available(yield* departurePreparation.get({ params: synthetic })).items,
            [],
          );
          assert.instanceOf(
            yield* departurePreparation
              .change({ params: synthetic, payload: link(plan, choice.target) })
              .pipe(Effect.flip),
            Conflict,
          );

          yield* apply(
            synthetic.uid,
            "missing-master",
            RemoteInstance.make({
              standalone: remoteEvent,
              override: { cancelled: false, recurrenceId: appointment.start },
            }),
          );
          assert.deepEqual(
            yield* departurePreparation.get({ params: synthetic }),
            PreparationUnavailable.make({ reason: "recurring" }),
          );

          yield* apply("first-master", "first-master", RemoteMaster.make({ event: remoteEvent }));
          assert.deepEqual(
            available(yield* departurePreparation.get({ params: synthetic })).items,
            [],
          );
        }),
    );
  });
}
