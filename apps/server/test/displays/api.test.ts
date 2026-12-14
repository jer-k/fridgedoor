import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict } from "@fridgedoor/domain/shared";
import { defaultDisplayDetails, defaultNightSchedule } from "@fridgedoor/domain/displays";
import { Effect, Layer, Result, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const serve = HttpRouter.serve(apiLayer(scheduler), {
  disableListenLog: true,
  disableLogger: true,
}).pipe(Layer.provide(IcsFeedPolicyLive));

const sqlite = layerUrl(":memory:");

const pg = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "sqlite", database: sqlite },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "postgres",
          database: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), (url) => layerUrl(url))),
        },
      ]),
];

const launchToday = { launch: "today", density: "wall", wallIdleReturn: true, version: 0 } as const;

const overnight = { version: 0, enabled: true, start: "21:30", end: "06:45" };

for (const { dialect, database } of databases) {
  layer(serve.pipe(Layer.provide(database), Layer.provideMerge(NodeHttpServer.layerTest)))(
    dialect,
    (it) => {
      it.effect("defaults independently and saves with retry-safe version checks", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const other = { id: SecureRandom.uuidV4Unsafe() };

          assert.deepEqual(yield* displays.get({ params }), {
            ...defaultDisplayDetails,
            id: params.id,
            version: 0,
          });

          const create = { params, payload: launchToday };
          const first = yield* displays.update(create);
          assert.deepEqual(first, { ...launchToday, id: params.id, version: 1 });
          assert.deepEqual(yield* displays.update(create), first);
          assert.deepEqual(yield* displays.get({ params: other }), {
            ...defaultDisplayDetails,
            id: other.id,
            version: 0,
          });

          const update = {
            params,
            payload: { ...launchToday, launch: "calendar" as const, version: first.version },
          };

          const second = yield* displays.update(update);
          assert.deepEqual(yield* displays.update(update), second);
          assert.deepEqual(yield* displays.update({ params, payload: second }), second);
          assert.instanceOf(yield* displays.update(create).pipe(Effect.flip), Conflict);
          assert.instanceOf(
            yield* displays
              .update({ params, payload: { ...second, version: 0 } })
              .pipe(Effect.flip),
            Conflict,
          );
          assert.deepEqual(yield* displays.get({ params }), second);
        }),
      );

      it.effect("commits one of two changes from the same revision", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const first = yield* displays.update({ params, payload: launchToday });

          const write = (launch: "calendar" | "tasks") =>
            displays.update({ params, payload: { ...first, launch } }).pipe(Effect.result);

          const results = yield* Effect.all([write("calendar"), write("tasks")], {
            concurrency: 2,
          });

          const [updated] = results.filter(Result.isSuccess);
          const [rejected] = results.filter(Result.isFailure);
          assert.isDefined(updated);
          assert.instanceOf(rejected?.failure, Conflict);
          assert.equal(updated.success.version, 2);
          assert.deepEqual(yield* displays.get({ params }), updated.success);
        }),
      );

      it.effect("validates the ID and full write payload at the HTTP boundary", () =>
        Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient;
          const path = `/api/displays/${SecureRandom.uuidV4Unsafe()}`;
          const request = HttpClientRequest.put(path);

          assert.equal((yield* http.get("/api/displays/browser")).status, 400);

          for (const payload of [
            { ...launchToday, launch: "settings" },
            { ...launchToday, density: "compact" },
            { ...launchToday, wallIdleReturn: "true" },
            { ...launchToday, version: -1 },
            { ...launchToday, version: 1.5 },
            { ...launchToday, version: 2_147_483_648 },
            defaultDisplayDetails,
          ]) {
            const response = yield* http.execute(
              request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)),
            );

            assert.equal(response.status, 400);
          }

          assert.equal((yield* http.get("/api/displays")).status, 404);
        }),
      );

      it.effect("signals a committed display write on the household change stream", () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const stream = yield* client.changes.stream();

          const received = yield* stream.pipe(
            Stream.tap((signal) =>
              signal === "ready"
                ? client.displays.update({ params, payload: launchToday })
                : Effect.void,
            ),
            Stream.take(2),
            Stream.runCollect,
          );

          assert.deepEqual(received, ["ready", "changed"]);
          assert.equal((yield* client.displays.get({ params })).version, 1);
        }),
      );

      it.effect("versions a night schedule independently of preferences and other displays", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const other = { id: SecureRandom.uuidV4Unsafe() };
          const preferences = yield* displays.update({ params, payload: launchToday });

          assert.deepEqual(yield* displays.getNightSchedule({ params }), {
            id: params.id,
            version: 0,
            ...defaultNightSchedule,
          });

          const create = { params, payload: overnight };
          const first = yield* displays.updateNightSchedule(create);
          assert.deepEqual(first, { id: params.id, ...overnight, version: 1 });
          assert.deepEqual(yield* displays.updateNightSchedule(create), first);

          const disable = { params, payload: { ...overnight, version: 1, enabled: false } };
          const second = yield* displays.updateNightSchedule(disable);
          assert.deepEqual(second, { ...first, version: 2, enabled: false });
          assert.deepEqual(yield* displays.updateNightSchedule(disable), second);
          assert.deepEqual(
            yield* displays.updateNightSchedule({ params, payload: second }),
            second,
          );
          assert.instanceOf(
            yield* displays.updateNightSchedule(create).pipe(Effect.flip),
            Conflict,
          );

          assert.deepEqual(yield* displays.getNightSchedule({ params }), second);
          assert.deepEqual(yield* displays.get({ params }), preferences);
          assert.deepEqual(yield* displays.getNightSchedule({ params: other }), {
            id: other.id,
            version: 0,
            ...defaultNightSchedule,
          });
        }),
      );

      it.effect("only one concurrent edit can change a schedule from the same revision", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const first = yield* displays.updateNightSchedule({ params, payload: overnight });

          const write = (start: string) =>
            displays
              .updateNightSchedule({ params, payload: { ...first, start } })
              .pipe(Effect.result);

          const results = yield* Effect.all([write("08:00"), write("22:00")], { concurrency: 2 });
          const [updated] = results.filter(Result.isSuccess);
          const [rejected] = results.filter(Result.isFailure);

          assert.isDefined(updated);
          assert.instanceOf(rejected?.failure, Conflict);
          assert.equal(updated.success.version, 2);
          assert.deepEqual(yield* displays.getNightSchedule({ params }), updated.success);
        }),
      );

      it.effect("rejects invalid IDs, times and revisions over HTTP", () =>
        Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient;
          const path = `/api/displays/${SecureRandom.uuidV4Unsafe()}/night-schedule`;
          const request = HttpClientRequest.put(path);

          assert.equal((yield* http.get("/api/displays/browser/night-schedule")).status, 400);

          for (const payload of [
            { ...overnight, start: "9:30" },
            { ...overnight, start: "21:30\n" },
            { ...overnight, end: "24:00" },
            { ...overnight, end: "07:60" },
            { ...overnight, end: overnight.start },
            { ...overnight, enabled: "true" },
            { ...overnight, version: -1 },
            { ...overnight, version: 0.5 },
            { ...overnight, version: 2_147_483_648 },
            defaultNightSchedule,
          ]) {
            const response = yield* http.execute(
              request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)),
            );

            assert.equal(response.status, 400);
          }
        }),
      );

      it.effect("signals a committed night schedule write on the household change stream", () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const stream = yield* client.changes.stream();

          const received = yield* stream.pipe(
            Stream.tap((signal) =>
              signal === "ready"
                ? client.displays.updateNightSchedule({ params, payload: overnight })
                : Effect.void,
            ),
            Stream.take(2),
            Stream.runCollect,
          );

          assert.deepEqual(received, ["ready", "changed"]);
          assert.equal((yield* client.displays.getNightSchedule({ params })).version, 1);
          assert.equal((yield* client.displays.get({ params })).version, 0);
        }),
      );
    },
  );
}
