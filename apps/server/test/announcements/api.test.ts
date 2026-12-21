import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import type { Change } from "@fridgedoor/domain/changes";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Option, Queue, Result, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(scheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const note = { id: "pool", text: "  Pool opens at 10 🏊\nBring <towels>!\t " };

const params = { announcementId: note.id };

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", url: undefined },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", url: pg }]),
])("Announcements over HTTP on $dialect", ({ url }) => {
  it.effect("preserves text, ordering and retry state after restart", () =>
    Effect.gen(function* () {
      const directory = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-announcements-"))),
        (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
      );

      const database =
        url === undefined ? join(directory, "household.sqlite") : yield* isolatedPostgresUrl(url);

      const saved = yield* Effect.gen(function* () {
        const { announcements } = yield* HttpApiClient.make(FridgedoorApi);

        const [created, response] = yield* announcements.create({
          payload: note,
          responseMode: "decoded-and-response",
        });

        assert.equal(response.status, 201);
        assert.deepEqual(created, { ...note, pinned: false, version: created.version });

        const plain = yield* announcements.create({ payload: { id: "a", text: "Plain note" } });
        const upper = yield* announcements.create({ payload: { id: "Pool", text: "Other note" } });

        const pin = (id: string, version: string) =>
          announcements.setPinned({
            params: { announcementId: id },
            payload: { version, pinned: true },
          });

        const pinned = yield* pin(note.id, created.version);
        const other = yield* pin(upper.id, upper.version);
        assert.notEqual(pinned.version, created.version);

        const edit = { version: pinned.version, text: "Pool opens at 11" };
        const updated = yield* announcements.update({ params, payload: edit });
        assert.deepEqual(updated, { ...pinned, text: edit.text, version: updated.version });
        assert.notEqual(updated.version, pinned.version);

        const discard = yield* announcements.create({ payload: { ...note, id: "discard" } });

        const removal = {
          params: { announcementId: discard.id },
          query: { version: discard.version },
        };

        yield* announcements.remove(removal);

        return { edit, updated, plain, other, discard, removal };
      }).pipe(Effect.provide(server(database)));

      yield* Effect.gen(function* () {
        const { announcements } = yield* HttpApiClient.make(FridgedoorApi);
        const { edit, updated, plain, other, discard, removal } = saved;
        assert.deepEqual(yield* announcements.list(), [other, updated, plain]);
        assert.deepEqual(yield* announcements.create({ payload: note }), updated);
        assert.instanceOf(
          yield* announcements.create({ payload: { ...note, text: edit.text } }).pipe(Effect.flip),
          Conflict,
        );
        assert.deepEqual(yield* announcements.update({ params, payload: edit }), updated);
        assert.equal(
          (yield* announcements.remove({ ...removal, responseMode: "response-only" })).status,
          204,
        );
        assert.instanceOf(
          yield* announcements
            .create({ payload: { id: discard.id, text: discard.text } })
            .pipe(Effect.flip),
          Conflict,
        );

        const unpin = { params, payload: { version: updated.version, pinned: false } };
        const unpinned = yield* announcements.setPinned(unpin);
        assert.isFalse(unpinned.pinned);
        assert.notEqual(unpinned.version, updated.version);
        assert.deepEqual(yield* announcements.setPinned(unpin), unpinned);
        assert.deepEqual(yield* announcements.list(), [other, plain, unpinned]);
        assert.instanceOf(
          yield* announcements.update({ params, payload: edit }).pipe(Effect.flip),
          Conflict,
        );
      }).pipe(Effect.provide(server(database)));
    }),
  );

  const testServer = Layer.unwrap(
    url === undefined
      ? Effect.succeed(server(":memory:"))
      : Effect.map(isolatedPostgresUrl(url), server),
  );

  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("rejects invalid wire requests and distinguishes missing IDs", () =>
      Effect.gen(function* () {
        const { announcements } = yield* HttpApiClient.make(FridgedoorApi);
        const http = yield* HttpClient.HttpClient;
        const post = HttpClientRequest.post("/api/announcements");
        const path = `/api/announcements/${note.id}`;
        const put = HttpClientRequest.put(path);
        const pin = HttpClientRequest.put(`${path}/pin`);
        const version = "c3384642-d560-46eb-973e-825a5a742545";

        for (const payload of [
          { ...note, id: "" },
          { ...note, id: "bad/id" },
          { ...note, id: "a".repeat(129) },
          { ...note, text: " \r\n\t " },
          { ...note, text: "pool\0text" },
          { ...note, text: "\uD800" },
          { ...note, text: "🏊".repeat(501) },
        ]) {
          assert.equal(
            (yield* http.execute(HttpClientRequest.bodyJsonUnsafe(post, payload))).status,
            400,
          );
        }

        for (const request of [
          HttpClientRequest.bodyJsonUnsafe(put, { text: note.text }),
          HttpClientRequest.bodyJsonUnsafe(put, { text: "", version }),
          HttpClientRequest.bodyJsonUnsafe(pin, { pinned: "true", version }),
          HttpClientRequest.bodyJsonUnsafe(pin, { pinned: true, version: "bad" }),
          HttpClientRequest.delete(path),
          HttpClientRequest.delete(`${path}?version=bad`),
        ]) {
          assert.equal((yield* http.execute(request)).status, 400);
        }

        for (const request of [
          announcements.update({ params, payload: { version, text: note.text } }),
          announcements.setPinned({ params, payload: { version, pinned: true } }),
          announcements.remove({ params, query: { version } }),
        ]) {
          assert.deepEqual(yield* request.pipe(Effect.flip), new NotFound({ id: note.id }));
        }

        assert.deepEqual(yield* announcements.list(), []);
        const limited = { id: "a".repeat(128), text: "🏊".repeat(500) };
        assert.deepInclude(yield* announcements.create({ payload: limited }), limited);
      }),
    );

    it.effect(
      "serializes competing writes and reserves deleted IDs against concurrent creates",
      () =>
        Effect.gen(function* () {
          const { announcements } = yield* HttpApiClient.make(FridgedoorApi);
          const create = announcements.create({ payload: note });

          const [first, replayed] = yield* Effect.all([create, create], {
            concurrency: "unbounded",
          });

          assert.deepEqual(replayed, first);

          const edit = { params, payload: { version: first.version, text: "New text" } };
          const pin = { params, payload: { version: first.version, pinned: true } };

          const [edited, pinned] = yield* Effect.all(
            [
              announcements.update(edit).pipe(Effect.result),
              announcements.setPinned(pin).pipe(Effect.result),
            ],
            { concurrency: "unbounded" },
          );

          const [winner] = yield* announcements.list();
          assert.isDefined(winner);
          const conflict = new Conflict({ id: note.id });

          if (Result.isSuccess(edited)) {
            assert.deepEqual(edited.success, winner);
            assert.deepEqual(pinned, Result.fail(conflict));
            assert.deepEqual(yield* announcements.update(edit), winner);
          } else {
            assert.deepEqual(edited.failure, conflict);
            assert.deepEqual(pinned, Result.succeed(winner));
            assert.deepEqual(yield* announcements.setPinned(pin), winner);
          }

          assert.deepEqual(
            yield* announcements
              .remove({ params, query: { version: first.version } })
              .pipe(Effect.flip),
            conflict,
          );

          const remove = announcements.remove({
            params,
            query: { version: winner.version },
            responseMode: "response-only",
          });

          const [deletion, duplicate, retriedCreate] = yield* Effect.all(
            [remove, remove, create.pipe(Effect.result)],
            { concurrency: "unbounded" },
          );

          assert.equal(deletion.status, 204);
          assert.equal(duplicate.status, 204);

          if (Result.isSuccess(retriedCreate)) {
            assert.deepEqual(retriedCreate.success, winner);
          } else {
            assert.deepEqual(retriedCreate.failure, conflict);
          }

          assert.deepEqual(yield* announcements.list(), []);
          assert.deepEqual(yield* create.pipe(Effect.flip), conflict);
          assert.deepEqual(
            yield* announcements.update(edit).pipe(Effect.flip),
            new NotFound({ id: note.id }),
          );
          assert.deepEqual(
            yield* announcements
              .remove({ params, query: { version: first.version } })
              .pipe(Effect.flip),
            conflict,
          );

          const replacement = yield* announcements.create({
            payload: { ...note, id: "replacement" },
          });

          yield* remove;
          assert.deepEqual(yield* announcements.list(), [replacement]);
        }),
    );

    it.effect(
      "publishes committed changes and rejects stale no-ops from a different operation",
      () =>
        Effect.gen(function* () {
          const { announcements, changes } = yield* HttpApiClient.make(FridgedoorApi);
          const stream = yield* changes.stream();
          const queue = yield* Queue.unbounded<typeof Change.Type>();
          const next = Queue.take(queue);
          yield* Stream.runForEach(stream, (change) => Queue.offer(queue, change)).pipe(
            Effect.forkScoped,
          );
          assert.equal(yield* next, "ready");

          const created = yield* announcements.create({ payload: note });
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* announcements.list(), [created]);

          const edit = { params, payload: { version: created.version, text: "Bring snacks" } };
          const edited = yield* announcements.update(edit);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* announcements.list(), [edited]);

          assert.deepEqual(yield* announcements.update(edit), edited);
          assert.instanceOf(
            yield* announcements
              .setPinned({ params, payload: { version: created.version, pinned: false } })
              .pipe(Effect.flip),
            Conflict,
          );
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          const pin = { params, payload: { version: edited.version, pinned: true } };
          const pinned = yield* announcements.setPinned(pin);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* announcements.list(), [pinned]);

          assert.deepEqual(yield* announcements.setPinned(pin), pinned);
          assert.deepEqual(
            yield* announcements.setPinned({
              params,
              payload: { ...pin.payload, version: pinned.version },
            }),
            pinned,
          );
          assert.instanceOf(
            yield* announcements
              .update({ params, payload: { version: edited.version, text: edited.text } })
              .pipe(Effect.flip),
            Conflict,
          );
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          const removal = { params, query: { version: pinned.version } };
          yield* announcements.remove(removal);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* announcements.list(), []);
          yield* announcements.remove(removal);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));
        }),
    );
  });
});
