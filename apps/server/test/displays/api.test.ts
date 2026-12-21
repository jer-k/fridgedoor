import { NodeHttpServer } from "@effect/platform-node";
import { assert, it as test, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict } from "@fridgedoor/domain/shared";
import type { Change } from "@fridgedoor/domain/changes";
import {
  defaultDisplayAppearance,
  defaultDisplayDetails,
  defaultDisplayScreensaver,
  defaultNightSchedule,
  defaultTodayWidgets,
  type DisplayAppearanceWrite,
  type DisplayScreensaverWrite,
  type TodayLayoutWrite,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Option, Queue, Result, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { todayLayoutsTable } from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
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

const darkPlum = { version: 0, colorScheme: "dark", palette: "plum" } as const;

const demoScreensaver = { version: 0, enabled: true, idleSeconds: 420, slideSeconds: 45 };

const customTodayWidgets = defaultTodayWidgets.toReversed().map(({ id, visible, size }) => ({
  id,
  visible: id === "weather" ? false : visible,
  size: id === "chores" ? ("wide" as const) : size,
}));

for (const { dialect, database } of databases) {
  test.effect(`replays a screensaver save after restarting on ${dialect}`, () =>
    Effect.gen(function* () {
      const directory = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-screensaver-"))),
        (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
      );

      const url =
        dialect === "postgres" && pg !== undefined
          ? yield* isolatedPostgresUrl(pg)
          : join(directory, "household.sqlite");

      const server = () =>
        serve.pipe(Layer.provide(layerUrl(url)), Layer.provideMerge(NodeHttpServer.layerTest));

      const params = { id: SecureRandom.uuidV4Unsafe() };
      const request = { params, payload: demoScreensaver };

      const saved = yield* Effect.gen(function* () {
        const { displays } = yield* HttpApiClient.make(FridgedoorApi);

        return yield* displays.updateScreensaver(request);
      }).pipe(Effect.provide(server()));

      yield* Effect.gen(function* () {
        const { displays } = yield* HttpApiClient.make(FridgedoorApi);
        assert.equal(saved.version, 1);
        assert.deepEqual(yield* displays.updateScreensaver(request), saved);
        assert.instanceOf(
          yield* displays
            .updateScreensaver({ params, payload: { ...demoScreensaver, enabled: false } })
            .pipe(Effect.flip),
          Conflict,
        );
        assert.deepEqual(yield* displays.getScreensaver({ params }), saved);
      }).pipe(Effect.provide(server()));
    }),
  );

  layer(serve.pipe(Layer.provideMerge(database), Layer.provideMerge(NodeHttpServer.layerTest)))(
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

      it.effect("saves and resets Today independently with revision checks and safe retries", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const other = { id: SecureRandom.uuidV4Unsafe() };

          const defaults = {
            id: params.id,
            version: 0,
            customized: false,
            widgets: defaultTodayWidgets,
          };

          const preferences = yield* displays.update({ params, payload: launchToday });
          const night = yield* displays.updateNightSchedule({ params, payload: overnight });

          assert.deepEqual(yield* displays.getTodayLayout({ params }), defaults);
          assert.deepEqual(
            yield* displays.updateTodayLayout({ params, payload: { version: 0, widgets: null } }),
            defaults,
          );

          const create = { params, payload: { version: 0, widgets: customTodayWidgets } };
          const saved = yield* displays.updateTodayLayout(create);
          assert.deepEqual(saved, {
            id: params.id,
            version: 1,
            customized: true,
            widgets: customTodayWidgets,
          });
          assert.deepEqual(yield* displays.getTodayLayout({ params }), saved);
          assert.deepEqual(yield* displays.updateTodayLayout(create), saved);
          assert.deepEqual(yield* displays.updateTodayLayout({ params, payload: saved }), saved);

          const reset = { params, payload: { version: saved.version, widgets: null } };
          const restored = yield* displays.updateTodayLayout(reset);
          assert.deepEqual(restored, { ...defaults, version: 2 });
          assert.deepEqual(yield* displays.getTodayLayout({ params }), restored);
          assert.deepEqual(yield* displays.updateTodayLayout(reset), restored);
          assert.deepEqual(
            yield* displays.updateTodayLayout({
              params,
              payload: { version: restored.version, widgets: null },
            }),
            restored,
          );
          assert.instanceOf(yield* displays.updateTodayLayout(create).pipe(Effect.flip), Conflict);
          assert.instanceOf(
            yield* displays
              .updateTodayLayout({
                ...create,
                payload: { ...create.payload, version: saved.version },
              })
              .pipe(Effect.flip),
            Conflict,
          );
          assert.deepEqual(yield* displays.getTodayLayout({ params: other }), {
            ...defaults,
            id: other.id,
          });
          assert.deepEqual(yield* displays.get({ params }), preferences);
          assert.deepEqual(yield* displays.getNightSchedule({ params }), night);
        }),
      );

      it.effect("commits one competing Today edit per revision, including initial creation", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };

          const write = (version: number, widgets: typeof customTodayWidgets | null) =>
            displays
              .updateTodayLayout({ params, payload: { version, widgets } })
              .pipe(Effect.result);

          const firstEdits = yield* Effect.all(
            [write(0, customTodayWidgets), write(0, customTodayWidgets.toReversed())],
            {
              concurrency: 2,
            },
          );

          const laterEdits = yield* Effect.all(
            [
              write(1, null),
              write(1, customTodayWidgets.slice(1).concat(customTodayWidgets.slice(0, 1))),
            ],
            {
              concurrency: 2,
            },
          );

          for (const [index, results] of [firstEdits, laterEdits].entries()) {
            const [updated] = results.filter(Result.isSuccess);
            const [rejected] = results.filter(Result.isFailure);
            assert.isDefined(updated);
            assert.instanceOf(rejected?.failure, Conflict);
            assert.equal(updated.success.version, index + 1);
          }

          const [last] = laterEdits.filter(Result.isSuccess);
          assert.deepEqual(yield* displays.getTodayLayout({ params }), last?.success);
        }),
      );

      it.effect(
        "appends a newly available widget to saved layouts without changing their revision",
        () =>
          Effect.gen(function* () {
            const { displays } = yield* HttpApiClient.make(FridgedoorApi);
            const sql = yield* SqlClient.SqlClient;
            const params = { id: SecureRandom.uuidV4Unsafe() };
            const saved = customTodayWidgets.filter(({ id }) => id !== "announcements");
            yield* sql`INSERT INTO ${sql(todayLayoutsTable)} (id, version, widgets)
                     VALUES (${params.id}, 4, ${JSON.stringify(saved)})`;

            const layout = yield* displays.getTodayLayout({ params });
            assert.deepEqual(layout, {
              id: params.id,
              version: 4,
              customized: true,
              widgets: [
                ...saved,
                ...defaultTodayWidgets.filter(({ id }) => id === "announcements"),
              ],
            });
            assert.deepEqual(
              yield* displays.updateTodayLayout({ params, payload: layout }),
              layout,
            );
          }),
      );

      it.effect("keeps an unknown widget in place during edits and retries until reset", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const sql = yield* SqlClient.SqlClient;
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const future = { id: "future-widget", visible: false, size: "wide", extra: "preserve" };
          const saved = [defaultTodayWidgets[0], future, ...defaultTodayWidgets.slice(1)];
          const table = sql(todayLayoutsTable);
          yield* sql`INSERT INTO ${table} (id, version, widgets)
                     VALUES (${params.id}, 3, ${JSON.stringify(saved)})`;

          const layout = yield* displays.getTodayLayout({ params });
          assert.deepEqual(layout.widgets, defaultTodayWidgets);

          const edit = {
            params,
            payload: { version: layout.version, widgets: customTodayWidgets },
          };

          const updated = yield* displays.updateTodayLayout(edit);
          assert.equal(updated.version, 4);
          assert.deepEqual(updated.widgets, customTodayWidgets);
          assert.deepEqual(yield* displays.updateTodayLayout(edit), updated);
          assert.deepEqual(yield* displays.getTodayLayout({ params }), updated);

          const stored = sql<{ readonly widgets: string }>`
            SELECT widgets FROM ${table} WHERE id = ${params.id}
          `;

          assert.deepEqual(yield* stored, [
            {
              widgets: JSON.stringify([
                customTodayWidgets[0],
                future,
                ...customTodayWidgets.slice(1),
              ]),
            },
          ]);

          const reset = yield* displays.updateTodayLayout({
            params,
            payload: { version: updated.version, widgets: null },
          });

          assert.isFalse(reset.customized);
          assert.equal(reset.version, 5);
          assert.deepEqual(yield* stored, [{ widgets: "null" }]);
        }),
      );

      it.effect("keeps rewards opt-in and preserves its slot through legacy writes", () =>
        Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient;
          const sql = yield* SqlClient.SqlClient;
          const id = SecureRandom.uuidV4Unsafe();
          const path = `/api/displays/${id}/today-layout`;
          const legacy = defaultTodayWidgets.filter(({ id }) => id !== "rewards-progress");
          const rewardWidget = { id: "rewards-progress", visible: true, size: "wide" } as const;
          const table = sql(todayLayoutsTable);
          yield* sql`INSERT INTO ${table} (id, version, widgets)
                     VALUES (${id}, 4, ${JSON.stringify(legacy)})`;

          const put = (version: number, widgets: typeof TodayLayoutWrite.Type.widgets) =>
            http.execute(
              HttpClientRequest.put(path).pipe(
                HttpClientRequest.bodyJsonUnsafe({ version, widgets }),
              ),
            );

          const existing = { id, version: 4, customized: true, widgets: defaultTodayWidgets };
          assert.deepEqual(yield* (yield* http.get(path)).json, existing);

          const reordered = legacy.toReversed();

          const first = {
            ...existing,
            version: 5,
            widgets: [...reordered, ...defaultTodayWidgets.slice(legacy.length)],
          };

          const firstSave = yield* put(4, reordered);
          assert.equal(firstSave.status, 200);
          assert.deepEqual(yield* firstSave.json, first);
          assert.deepEqual(yield* (yield* put(4, reordered)).json, first);

          const optedIn = [...reordered.slice(0, 1), rewardWidget, ...reordered.slice(1)];
          const optIn = yield* put(5, optedIn);
          assert.equal(optIn.status, 200);
          assert.deepEqual(yield* optIn.json, { ...first, version: 6, widgets: optedIn });

          const edited = {
            ...first,
            version: 7,
            widgets: [defaultTodayWidgets[0], rewardWidget, ...legacy.slice(1)],
          };

          const legacySave = yield* put(6, legacy);
          assert.equal(legacySave.status, 200);
          assert.deepEqual(yield* legacySave.json, edited);
          assert.deepEqual(yield* (yield* put(6, legacy)).json, edited);
          assert.deepEqual(yield* (yield* http.get(path)).json, edited);

          assert.deepEqual(yield* (yield* put(7, null)).json, {
            ...existing,
            version: 8,
            customized: false,
          });
        }),
      );

      it.effect("recovers unreadable widget data only through a versioned reset", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const sql = yield* SqlClient.SqlClient;
          const params = { id: SecureRandom.uuidV4Unsafe() };
          yield* sql`INSERT INTO ${sql(todayLayoutsTable)} (id, version, widgets)
                     VALUES (${params.id}, 3, 'invalid')`;
          const layout = yield* displays.getTodayLayout({ params });
          assert.deepEqual(layout, {
            ...params,
            version: 3,
            customized: false,
            widgets: defaultTodayWidgets,
          });

          for (const payload of [
            { version: 2, widgets: null },
            { version: 3, widgets: customTodayWidgets },
          ]) {
            assert.instanceOf(
              yield* displays.updateTodayLayout({ params, payload }).pipe(Effect.flip),
              Conflict,
            );
          }

          const reset = { params, payload: { version: 3, widgets: null } };
          assert.deepEqual(yield* displays.updateTodayLayout(reset), { ...layout, version: 4 });
          assert.deepEqual(yield* displays.updateTodayLayout(reset), { ...layout, version: 4 });
        }),
      );

      it.effect("rejects invalid Today layout IDs, order and sizing over HTTP", () =>
        Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient;
          const path = `/api/displays/${SecureRandom.uuidV4Unsafe()}/today-layout`;
          const request = HttpClientRequest.put(path);
          const [first, , ...rest] = customTodayWidgets;
          assert.equal((yield* http.get("/api/displays/browser/today-layout")).status, 400);

          for (const payload of [
            { version: 0, widgets: [...rest, first, first] },
            { version: 0, widgets: [...rest, first] },
            { version: 0, widgets: [...customTodayWidgets, first] },
            {
              version: 0,
              widgets: [{ ...first, id: "unknown-widget" }, ...customTodayWidgets.slice(1)],
            },
            {
              version: 0,
              widgets: [{ ...first, size: "extra-large" }, ...customTodayWidgets.slice(1)],
            },
            {
              version: 0,
              widgets: [{ ...first, visible: "false" }, ...customTodayWidgets.slice(1)],
            },
            { version: 0 },
            { version: -1, widgets: null },
          ]) {
            assert.equal(
              (yield* http.execute(request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)))).status,
              400,
            );
          }

          assert.deepInclude(yield* (yield* http.get(path)).json, {
            version: 0,
            customized: false,
          });
        }),
      );

      it.effect("signals committed Today saves and resets on the household change stream", () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const stream = yield* client.changes.stream();

          const received = yield* stream.pipe(
            Stream.take(3),
            Stream.mapEffect(
              Effect.fnUntraced(function* (signal, index) {
                const observed = yield* client.displays.getTodayLayout({ params });

                if (index < 2) {
                  yield* client.displays.updateTodayLayout({
                    params,
                    payload: {
                      version: observed.version,
                      widgets: index === 0 ? customTodayWidgets : null,
                    },
                  });
                }

                return { signal, version: observed.version, customized: observed.customized };
              }),
            ),
            Stream.runCollect,
          );

          assert.deepEqual(received, [
            { signal: "ready", version: 0, customized: false },
            { signal: "changed", version: 1, customized: true },
            { signal: "changed", version: 2, customized: false },
          ]);
        }),
      );

      it.effect("versions appearance separately from launch, night schedule and Today layout", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const other = { id: SecureRandom.uuidV4Unsafe() };
          const preferences = yield* displays.update({ params, payload: launchToday });
          const schedule = yield* displays.updateNightSchedule({ params, payload: overnight });

          const layout = yield* displays.updateTodayLayout({
            params,
            payload: { version: 0, widgets: customTodayWidgets },
          });

          assert.deepEqual(yield* displays.getAppearance({ params }), {
            id: params.id,
            version: 0,
            colorScheme: "system",
            palette: "orchard",
          });

          const create = { params, payload: darkPlum };
          const first = yield* displays.updateAppearance(create);
          assert.deepEqual(first, { ...darkPlum, id: params.id, version: 1 });
          assert.deepEqual(yield* displays.updateAppearance(create), first);

          const restore = { params, payload: { ...defaultDisplayAppearance, version: 1 } };
          const second = yield* displays.updateAppearance(restore);
          assert.deepEqual(second, { id: params.id, version: 2, ...defaultDisplayAppearance });
          assert.deepEqual(yield* displays.updateAppearance(restore), second);
          assert.deepEqual(yield* displays.updateAppearance({ params, payload: second }), second);
          assert.instanceOf(
            yield* displays
              .updateAppearance({ params, payload: { ...defaultDisplayAppearance, version: 0 } })
              .pipe(Effect.flip),
            Conflict,
          );

          assert.deepEqual(yield* displays.get({ params }), preferences);
          assert.deepEqual(yield* displays.getNightSchedule({ params }), schedule);
          assert.deepEqual(yield* displays.getTodayLayout({ params }), layout);
          yield* displays.updateTodayLayout({
            params,
            payload: { version: layout.version, widgets: null },
          });
          assert.deepEqual(yield* displays.getAppearance({ params }), second);
          assert.deepEqual(yield* displays.getAppearance({ params: other }), {
            id: other.id,
            version: 0,
            ...defaultDisplayAppearance,
          });
        }),
      );

      it.effect("allows only one competing appearance write per revision", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };

          const write = (payload: typeof DisplayAppearanceWrite.Type) =>
            displays.updateAppearance({ params, payload }).pipe(Effect.result);

          for (const [version, left, right] of [
            [0, "cider", "slate"],
            [1, "orchard", "plum"],
          ] as const) {
            const results = yield* Effect.all(
              [
                write({ version, colorScheme: "light", palette: left }),
                write({ version, colorScheme: "dark", palette: right }),
              ],
              { concurrency: 2 },
            );

            const [updated] = results.filter(Result.isSuccess);
            const [rejected] = results.filter(Result.isFailure);

            assert.isDefined(updated);
            assert.instanceOf(rejected?.failure, Conflict);
            assert.equal(updated.success.version, version + 1);
            assert.deepEqual(yield* displays.getAppearance({ params }), updated.success);
          }

          assert.equal((yield* displays.get({ params })).version, 0);
          assert.equal((yield* displays.getNightSchedule({ params })).version, 0);
        }),
      );

      it.effect(
        "validates appearance IDs and full payloads and returns stale conflicts over HTTP",
        () =>
          Effect.gen(function* () {
            const http = yield* HttpClient.HttpClient;
            const path = `/api/displays/${SecureRandom.uuidV4Unsafe()}/appearance`;
            const request = HttpClientRequest.put(path);

            assert.equal((yield* http.get("/api/displays/browser/appearance")).status, 400);

            for (const payload of [
              { ...darkPlum, colorScheme: "auto" },
              { ...darkPlum, palette: "#abcdef" },
              { ...darkPlum, version: -1 },
              { ...darkPlum, version: 0.5 },
              { ...darkPlum, version: 2_147_483_648 },
              { version: 0, colorScheme: "dark" },
              { version: 0, palette: "plum" },
              defaultDisplayAppearance,
            ]) {
              const response = yield* http.execute(
                request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)),
              );

              assert.equal(response.status, 400);
            }

            const write = (payload: typeof DisplayAppearanceWrite.Type) =>
              http.execute(request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)));

            assert.equal((yield* write(darkPlum)).status, 200);
            assert.equal((yield* write({ ...darkPlum, palette: "orchard" })).status, 409);
          }),
      );

      it.effect(
        "signals committed appearance changes and stays silent for retries and conflicts",
        () =>
          Effect.gen(function* () {
            const { displays, changes } = yield* HttpApiClient.make(FridgedoorApi);
            const params = { id: SecureRandom.uuidV4Unsafe() };
            const stream = yield* changes.stream();
            const signals = yield* Queue.unbounded<typeof Change.Type>();
            const next = Queue.take(signals);

            yield* Stream.runForEach(stream, (signal) => Queue.offer(signals, signal)).pipe(
              Effect.forkScoped,
            );
            assert.equal(yield* next, "ready");

            const create = { params, payload: darkPlum };
            const first = yield* displays.updateAppearance(create);
            assert.equal(yield* next, "changed");
            assert.deepEqual(yield* displays.getAppearance({ params }), first);

            assert.deepEqual(yield* displays.updateAppearance(create), first);
            assert.deepEqual(yield* displays.updateAppearance({ params, payload: first }), first);
            assert.instanceOf(
              yield* displays
                .updateAppearance({ params, payload: { ...darkPlum, colorScheme: "light" } })
                .pipe(Effect.flip),
              Conflict,
            );

            const unexpected = yield* TestClock.withLive(
              next.pipe(Effect.timeoutOption("150 millis")),
            );

            assert.isTrue(Option.isNone(unexpected));

            const second = yield* displays.updateAppearance({
              params,
              payload: { ...first, colorScheme: "light" },
            });

            assert.equal(yield* next, "changed");
            assert.deepEqual(yield* displays.getAppearance({ params }), second);
          }),
      );

      it.effect("versions screensaver settings separately from other settings and displays", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const other = { id: SecureRandom.uuidV4Unsafe() };
          const defaults = { version: 0, ...defaultDisplayScreensaver };

          assert.deepEqual(yield* displays.getScreensaver({ params }), {
            id: params.id,
            ...defaults,
          });
          const first = yield* displays.updateScreensaver({ params, payload: demoScreensaver });
          assert.deepEqual(first, { ...demoScreensaver, id: params.id, version: 1 });
          assert.equal((yield* displays.get({ params })).version, 0);
          assert.equal((yield* displays.getNightSchedule({ params })).version, 0);
          assert.equal((yield* displays.getTodayLayout({ params })).version, 0);
          assert.equal((yield* displays.getAppearance({ params })).version, 0);

          const preferences = yield* displays.update({ params, payload: launchToday });
          const schedule = yield* displays.updateNightSchedule({ params, payload: overnight });

          const layout = yield* displays.updateTodayLayout({
            params,
            payload: { version: 0, widgets: customTodayWidgets },
          });

          const appearance = yield* displays.updateAppearance({ params, payload: darkPlum });

          assert.deepEqual(yield* displays.getScreensaver({ params }), first);
          assert.deepEqual(yield* displays.getScreensaver({ params: other }), {
            id: other.id,
            ...defaults,
          });

          const restore = { params, payload: { ...defaults, version: 1 } };
          const second = yield* displays.updateScreensaver(restore);
          assert.deepEqual(second, { id: params.id, ...defaults, version: 2 });
          assert.deepEqual(yield* displays.updateScreensaver(restore), second);
          assert.instanceOf(
            yield* displays.updateScreensaver({ params, payload: defaults }).pipe(Effect.flip),
            Conflict,
          );

          assert.deepEqual(yield* displays.get({ params }), preferences);
          assert.deepEqual(yield* displays.getNightSchedule({ params }), schedule);
          assert.deepEqual(yield* displays.getTodayLayout({ params }), layout);
          assert.deepEqual(yield* displays.getAppearance({ params }), appearance);
        }),
      );

      it.effect("allows only one competing screensaver write per revision", () =>
        Effect.gen(function* () {
          const { displays } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };

          const write = (payload: typeof DisplayScreensaverWrite.Type) =>
            displays.updateScreensaver({ params, payload }).pipe(Effect.result);

          for (const [version, left, right] of [
            [0, 330, 420],
            [1, 520, 650],
          ] as const) {
            const results = yield* Effect.all(
              [
                write({ ...demoScreensaver, version, idleSeconds: left }),
                write({ ...demoScreensaver, version, idleSeconds: right }),
              ],
              { concurrency: 2 },
            );

            const [updated] = results.filter(Result.isSuccess);
            const [rejected] = results.filter(Result.isFailure);

            assert.isDefined(updated);
            assert.instanceOf(rejected?.failure, Conflict);
            assert.equal(updated.success.version, version + 1);
            assert.deepEqual(yield* displays.getScreensaver({ params }), updated.success);
          }
        }),
      );

      it.effect("rejects invalid screensaver settings and media fields over HTTP", () =>
        Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient;
          const id = SecureRandom.uuidV4Unsafe();
          const path = `/api/displays/${id}/screensaver`;
          const request = HttpClientRequest.put(path);

          assert.equal((yield* http.get("/api/displays/browser/screensaver")).status, 400);

          for (const payload of [
            { ...demoScreensaver, enabled: "true" },
            { ...demoScreensaver, idleSeconds: 119 },
            { ...demoScreensaver, idleSeconds: 3601 },
            { ...demoScreensaver, idleSeconds: 120.5 },
            { ...demoScreensaver, slideSeconds: 9 },
            { ...demoScreensaver, slideSeconds: 121 },
            { ...demoScreensaver, slideSeconds: 10.5 },
            { ...demoScreensaver, version: -1 },
            { ...demoScreensaver, version: 0.5 },
            { ...demoScreensaver, version: 2_147_483_648 },
            { version: 0, enabled: false, idleSeconds: 300 },
            { ...demoScreensaver, imageName: "photo.webp" },
            { ...demoScreensaver, path: "/photos/demo.webp" },
            { ...demoScreensaver, url: "https://example.test/photo.webp" },
            { ...demoScreensaver, media: [] },
            { ...demoScreensaver, source: "private" },
            { ...demoScreensaver, privatePhotosAllowed: true },
            { ...demoScreensaver, consent: true },
          ]) {
            const response = yield* http.execute(
              request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)),
            );

            assert.equal(response.status, 400, JSON.stringify(payload));
          }

          const response = yield* http.get(path);
          assert.deepEqual(yield* response.json, { id, version: 0, ...defaultDisplayScreensaver });

          const write = (payload: typeof DisplayScreensaverWrite.Type) =>
            http.execute(request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)));

          const first = { ...demoScreensaver, idleSeconds: 120, slideSeconds: 10 };
          const second = { ...demoScreensaver, version: 1, idleSeconds: 3600, slideSeconds: 120 };
          assert.equal((yield* write(first)).status, 200);
          assert.equal((yield* write(second)).status, 200);
          assert.equal((yield* write(first)).status, 409);
        }),
      );

      it.effect("signals only committed screensaver changes", () =>
        Effect.gen(function* () {
          const { displays, changes } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { id: SecureRandom.uuidV4Unsafe() };
          const stream = yield* changes.stream();
          const signals = yield* Queue.unbounded<typeof Change.Type>();
          const next = Queue.take(signals);

          yield* Stream.runForEach(stream, (signal) => Queue.offer(signals, signal)).pipe(
            Effect.forkScoped,
          );
          assert.equal(yield* next, "ready");

          const create = { params, payload: demoScreensaver };
          const first = yield* displays.updateScreensaver(create);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* displays.getScreensaver({ params }), first);
          assert.deepEqual(yield* displays.updateScreensaver(create), first);
          assert.deepEqual(
            yield* displays.updateScreensaver({
              params,
              payload: { ...demoScreensaver, version: 1 },
            }),
            first,
          );
          assert.instanceOf(
            yield* displays
              .updateScreensaver({ params, payload: { ...demoScreensaver, enabled: false } })
              .pipe(Effect.flip),
            Conflict,
          );

          const unexpected = yield* TestClock.withLive(
            next.pipe(Effect.timeoutOption("150 millis")),
          );

          assert.isTrue(Option.isNone(unexpected));

          const second = yield* displays.updateScreensaver({
            params,
            payload: { ...demoScreensaver, version: 1, enabled: false },
          });

          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* displays.getScreensaver({ params }), second);
        }),
      );
    },
  );
}
