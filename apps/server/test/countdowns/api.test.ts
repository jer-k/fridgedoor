import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { Change } from "@fridgedoor/domain/changes";
import { Effect, Layer, Option, Queue, Result, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const isolatedDatabase = Effect.fnUntraced(function* (pg: string | undefined) {
  if (pg !== undefined) return yield* isolatedPostgresUrl(pg);

  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-countdown-test-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );

  return join(directory, "household.sqlite");
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(NodeSyncScheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const birthday = { id: "family-birthday", name: "  Family birthday 🎂  ", date: "2032-02-29" };

const params = { countdownId: birthday.id };

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", url: undefined },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", url: pg }]),
])("Countdown API on $dialect", ({ url }) => {
  it.effect("keeps dates, revisions and deleted IDs across server restarts", () =>
    Effect.gen(function* () {
      const database = yield* isolatedDatabase(url);

      const saved = yield* Effect.gen(function* () {
        const { countdowns } = yield* HttpApiClient.make(FridgedoorApi);

        const [created, response] = yield* countdowns.create({
          payload: birthday,
          responseMode: "decoded-and-response",
        });

        assert.equal(response.status, 201);
        assert.deepInclude(created, birthday);

        const old = yield* countdowns.create({
          payload: { id: "old", name: "Vacation", date: "1999-12-31" },
        });

        const sameDay = yield* countdowns.create({
          payload: { id: "School-Break", name: "School break", date: birthday.date },
        });

        const sameDayLaterId = yield* countdowns.create({
          payload: { id: "school-break", name: "Another school break", date: birthday.date },
        });

        const edit = { name: "Birthday party", date: birthday.date, version: created.version };
        const updated = yield* countdowns.update({ params, payload: edit });
        const temporary = yield* countdowns.create({ payload: { ...birthday, id: "temporary" } });

        const removal = {
          params: { countdownId: temporary.id },
          query: { version: temporary.version },
        };

        const deleted = yield* countdowns.remove({ ...removal, responseMode: "response-only" });

        assert.equal(deleted.status, 204);
        assert.notEqual(created.version, updated.version);

        return { old, sameDay, updated, sameDayLaterId, removal, edit };
      }).pipe(Effect.provide(server(database)));

      yield* Effect.gen(function* () {
        const { countdowns } = yield* HttpApiClient.make(FridgedoorApi);
        const { old, sameDay, updated, sameDayLaterId, removal, edit } = saved;

        assert.deepEqual(yield* countdowns.list(), [old, sameDay, updated, sameDayLaterId]);
        assert.deepEqual(yield* countdowns.get({ params }), updated);
        assert.deepEqual(yield* countdowns.create({ payload: birthday }), updated);
        assert.deepEqual(yield* countdowns.update({ params, payload: edit }), updated);
        assert.equal(
          (yield* countdowns.remove({ ...removal, responseMode: "response-only" })).status,
          204,
        );
        assert.instanceOf(
          yield* countdowns.get({ params: removal.params }).pipe(Effect.flip),
          NotFound,
        );
        assert.instanceOf(
          yield* countdowns
            .create({ payload: { ...birthday, id: removal.params.countdownId } })
            .pipe(Effect.flip),
          Conflict,
        );
      }).pipe(Effect.provide(server(database)));
    }),
  );

  const testServer = Layer.unwrap(Effect.map(isolatedDatabase(url), server));

  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("validates wire requests and returns typed errors for unknown IDs", () =>
      Effect.gen(function* () {
        const { countdowns } = yield* HttpApiClient.make(FridgedoorApi);
        const http = yield* HttpClient.HttpClient;
        const path = `/api/countdowns/${birthday.id}`;
        const post = HttpClientRequest.post("/api/countdowns");
        const put = HttpClientRequest.put(path);

        assert.deepEqual(yield* countdowns.list(), []);

        for (const change of [
          { id: "" },
          { id: "bad/id" },
          { id: "a".repeat(129) },
          { name: "   " },
          { name: "Family\nbirthday" },
          { name: "Family\0birthday" },
          { name: "\uD800" },
          { name: "a".repeat(121) },
          { date: "2031-02-29" },
          { date: "2032-04-31" },
          { date: "2032-2-29" },
          { date: "2032-02-29T00:00:00Z" },
        ]) {
          const request = post.pipe(HttpClientRequest.bodyJsonUnsafe({ ...birthday, ...change }));
          assert.equal((yield* http.execute(request)).status, 400);
        }

        const { name, date } = birthday;
        const version = "c3384642-d560-46eb-973e-825a5a742545";

        for (const request of [
          HttpClientRequest.get("/api/countdowns/bad%20id"),
          put.pipe(HttpClientRequest.bodyJsonUnsafe({ name, date })),
          put.pipe(HttpClientRequest.bodyJsonUnsafe({ name, version, date: "2032-13-01" })),
          HttpClientRequest.delete(path),
          HttpClientRequest.delete(`${path}?version=bogus`),
        ]) {
          assert.equal((yield* http.execute(request)).status, 400);
        }

        for (const lookup of [
          countdowns.get({ params }),
          countdowns.update({ params, payload: { name, date, version } }),
          countdowns.remove({ params, query: { version } }),
        ]) {
          assert.deepEqual(yield* lookup.pipe(Effect.flip), new NotFound({ id: birthday.id }));
        }

        assert.deepEqual(yield* countdowns.list(), []);
      }),
    );

    it.effect("keeps independent versions and rejects competing updates and stale deletes", () =>
      Effect.gen(function* () {
        const { countdowns } = yield* HttpApiClient.make(FridgedoorApi);
        const create = countdowns.create({ payload: birthday });
        const [first, retried] = yield* Effect.all([create, create], { concurrency: "unbounded" });

        assert.deepEqual(retried, first);
        assert.deepEqual(
          yield* countdowns
            .create({ payload: { ...birthday, date: "2032-03-01" } })
            .pipe(Effect.flip),
          new Conflict({ id: first.id }),
        );

        const other = yield* countdowns.create({ payload: { ...birthday, id: "other" } });

        const edits = [
          { name: "Birthday dinner", date: first.date, version: first.version },
          { name: first.name, date: "2032-03-01", version: first.version },
        ];

        const results = yield* Effect.forEach(
          edits,
          (payload) => countdowns.update({ params, payload }).pipe(Effect.result),
          { concurrency: "unbounded" },
        );

        const winner = results.find(Result.isSuccess);
        const replay = edits[results.findIndex(Result.isSuccess)];

        assert.lengthOf(results.filter(Result.isSuccess), 1);
        assert.deepEqual(results.find(Result.isFailure)?.failure, new Conflict({ id: first.id }));
        assert.isDefined(winner);
        assert.isDefined(replay);
        assert.deepEqual(yield* countdowns.update({ params, payload: replay }), winner.success);
        assert.deepEqual(yield* countdowns.get({ params: { countdownId: other.id } }), other);
        assert.deepEqual(
          yield* countdowns.remove({ params, query: { version: first.version } }).pipe(Effect.flip),
          new Conflict({ id: first.id }),
        );

        const latest = yield* countdowns.update({
          params,
          payload: {
            name: winner.success.name,
            version: winner.success.version,
            date: "2032-03-02",
          },
        });

        assert.deepEqual(yield* countdowns.get({ params }), latest);
        assert.instanceOf(
          yield* countdowns.update({ params, payload: replay }).pipe(Effect.flip),
          Conflict,
        );
      }),
    );

    it.effect("allows only one competing edit or delete and replays identical deletes", () =>
      Effect.gen(function* () {
        const { countdowns } = yield* HttpApiClient.make(FridgedoorApi);
        const { date, version } = yield* countdowns.create({ payload: birthday });
        const query = { version };

        const [edit, deletion] = yield* Effect.all(
          [
            countdowns
              .update({ params, payload: { name: "Cake day", date, version } })
              .pipe(Effect.result),
            countdowns.remove({ params, query }).pipe(Effect.result),
          ],
          { concurrency: "unbounded" },
        );

        if (Result.isSuccess(edit)) {
          assert.instanceOf(Result.isFailure(deletion) ? deletion.failure : undefined, Conflict);
          assert.deepEqual(yield* countdowns.get({ params }), edit.success);
        } else {
          assert.isTrue(Result.isSuccess(deletion));
          assert.instanceOf(edit.failure, NotFound);
        }

        const remove = countdowns.remove({
          params,
          query: Result.isSuccess(edit) ? { version: edit.success.version } : query,
          responseMode: "response-only",
        });

        const replies = yield* Effect.all([remove, remove], { concurrency: "unbounded" });

        assert.deepEqual(
          replies.map((reply) => reply.status),
          [204, 204],
        );
        assert.deepEqual(yield* countdowns.list(), []);
        assert.instanceOf(yield* countdowns.get({ params }).pipe(Effect.flip), NotFound);
        assert.instanceOf(
          yield* countdowns.create({ payload: birthday }).pipe(Effect.flip),
          Conflict,
        );
      }),
    );

    it.effect("signals committed changes once and stays silent for replays and failed writes", () =>
      Effect.gen(function* () {
        const { countdowns, changes: feed } = yield* HttpApiClient.make(FridgedoorApi);
        const stream = yield* feed.stream();
        const changes = yield* Queue.unbounded<typeof Change.Type>();
        const next = Queue.take(changes);

        yield* Stream.runForEach(stream, (change) => Queue.offer(changes, change)).pipe(
          Effect.forkScoped,
        );
        assert.equal(yield* next, "ready");

        const created = yield* countdowns.create({ payload: birthday });
        assert.equal(yield* next, "changed");
        assert.deepEqual(yield* countdowns.get({ params }), created);

        const { name, version } = created;
        const edit = { name, date: "2032-03-01", version };
        const updated = yield* countdowns.update({ params, payload: edit });
        assert.equal(yield* next, "changed");
        assert.deepEqual(yield* countdowns.list(), [updated]);

        const removal = { params, query: { version: updated.version } };

        assert.deepEqual(yield* countdowns.create({ payload: birthday }), updated);
        assert.deepEqual(yield* countdowns.update({ params, payload: edit }), updated);
        assert.deepEqual(
          yield* countdowns.update({ params, payload: { ...edit, version: updated.version } }),
          updated,
        );
        assert.instanceOf(
          yield* countdowns.remove({ params, query: { version } }).pipe(Effect.flip),
          Conflict,
        );
        assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

        yield* countdowns.remove(removal);
        assert.equal(yield* next, "changed");
        assert.deepEqual(yield* countdowns.list(), []);

        yield* countdowns.remove(removal);
        assert.instanceOf(
          yield* countdowns.remove({ params, query: { version } }).pipe(Effect.flip),
          Conflict,
        );
        assert.instanceOf(
          yield* countdowns.create({ payload: birthday }).pipe(Effect.flip),
          Conflict,
        );
        assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));
      }),
    );
  });
});
