import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict } from "@fridgedoor/domain/shared";
import {
  weatherAttribution,
  WeatherConfigurationDisabled,
  type WeatherLocation,
} from "@fridgedoor/domain/weather";
import { Context, Deferred, Effect, Fiber, Layer, Ref, Result, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { apiLayer } from "../../src/api.ts";
import { weatherSettingsTable } from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import {
  WeatherProvider,
  WeatherProviderError,
  type WeatherObservation,
} from "../../src/weather/provider.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const origin = { latitudeTenths: 0, longitudeTenths: -1400 };

const otherLocation = { latitudeTenths: 110, longitudeTenths: -1400 };

const initial = { version: 0, unit: "celsius", location: origin } as const;

const observation = {
  temperature: 15.4,
  weatherCode: 3,
  timeZone: "Etc/GMT+9",
  forecastDate: "2026-12-12",
  daily: { high: 17, low: 12 },
} satisfies WeatherObservation;

const makeFixture = Effect.gen(function* () {
  const calls: Array<typeof WeatherLocation.Type> = [];

  const reply = yield* Ref.make<Effect.Effect<WeatherObservation, WeatherProviderError>>(
    Effect.succeed(observation),
  );

  return { calls, reply };
});

class Fixture extends Context.Service<Fixture, Effect.Success<typeof makeFixture>>()("Fixture") {
  static readonly layer = Layer.effect(this, makeFixture);
}

const provider = Layer.effect(
  WeatherProvider,
  Effect.map(Fixture, ({ calls, reply }) =>
    Effect.fnUntraced(function* (location: typeof WeatherLocation.Type) {
      calls.push(location);

      return yield* Effect.flatten(Ref.get(reply));
    }),
  ),
);

const serve = HttpRouter.serve(apiLayer(scheduler, provider), {
  disableListenLog: true,
  disableLogger: true,
}).pipe(Layer.provide(IcsFeedPolicyLive), Layer.provideMerge(Fixture.layer));

const disabled = HttpRouter.serve(apiLayer(scheduler), {
  disableListenLog: true,
  disableLogger: true,
}).pipe(Layer.provide(IcsFeedPolicyLive));

const pg = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "sqlite", database: layerUrl(":memory:") },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "postgres",
          database: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), (url) => layerUrl(url))),
        },
      ]),
];

for (const { dialect, database } of databases) {
  const server = serve.pipe(
    Layer.provideMerge(database),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provideMerge(TestClock.layer()),
  );

  layer(server, { buildPerTest: true, excludeTestServices: true })(dialect, (it) => {
    it.effect(
      "defaults off, persists versioned settings and removes the location when cleared",
      () =>
        Effect.gen(function* () {
          const { weather } = yield* HttpApiClient.make(FridgedoorApi);
          const fixture = yield* Fixture;

          assert.deepEqual(yield* weather.getSettings(), {
            version: 0,
            unit: "celsius",
            location: null,
            canConfigure: true,
          });
          assert.deepEqual(yield* weather.get(), { status: "disabled", version: 0 });

          const create = { payload: initial };
          const created = yield* weather.updateSettings(create);

          assert.deepEqual(created, { ...initial, version: 1, canConfigure: true });
          assert.deepEqual(yield* weather.updateSettings(create), created);
          assert.deepEqual(
            yield* weather.updateSettings({ payload: { ...initial, version: 1 } }),
            created,
          );
          assert.deepEqual(yield* weather.getSettings(), created);
          assert.deepEqual(fixture.calls, []);

          const expected = {
            status: "fresh",
            attribution: { ...weatherAttribution, convertedToFahrenheit: false },
            version: 1,
            unit: "celsius",
            ...observation,
            fetchedAt: "1970-01-01T00:00:00Z",
          } as const;

          assert.deepEqual(yield* weather.get(), expected);

          const clear = { payload: { version: 1, unit: "celsius" as const, location: null } };

          assert.deepEqual(yield* weather.updateSettings(clear), {
            ...clear.payload,
            version: 2,
            canConfigure: true,
          });
          assert.deepEqual(yield* weather.get(), { status: "disabled", version: 2 });
          assert.instanceOf(yield* weather.updateSettings(create).pipe(Effect.flip), Conflict);

          const sql = yield* SqlClient.SqlClient;

          const rows =
            yield* sql`SELECT latitude_tenths, longitude_tenths FROM ${sql(weatherSettingsTable)}`;

          assert.deepEqual(rows, [{ latitude_tenths: null, longitude_tenths: null }]);
          assert.deepEqual(fixture.calls, [origin]);
        }),
    );

    it.effect("emits a household change and allows one concurrent write per revision", () =>
      Effect.gen(function* () {
        const { weather, changes: feed } = yield* HttpApiClient.make(FridgedoorApi);
        const changes = yield* feed.stream();

        const write = (location: typeof WeatherLocation.Type) =>
          weather.updateSettings({ payload: { ...initial, location } }).pipe(Effect.result);

        const received = yield* changes.pipe(
          Stream.tap((signal) =>
            signal === "ready"
              ? Effect.gen(function* () {
                  const results = yield* Effect.all([write(origin), write(otherLocation)], {
                    concurrency: 2,
                  });

                  const [saved] = results.filter(Result.isSuccess);
                  const [rejected] = results.filter(Result.isFailure);

                  assert.isDefined(saved);
                  assert.equal(saved.success.version, 1);
                  assert.instanceOf(rejected?.failure, Conflict);
                })
              : Effect.void,
          ),
          Stream.take(2),
          Stream.runCollect,
        );

        assert.deepEqual(received, ["ready", "changed"]);
        assert.equal((yield* weather.getSettings()).version, 1);
      }),
    );

    it.effect("rejects precise, out-of-range and unexpected fields without echoing inputs", () =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const request = HttpClientRequest.put("/api/weather/settings");

        for (const payload of [
          { ...initial, location: { ...origin, latitudeTenths: 23.456123 } },
          { ...initial, location: { ...origin, longitudeTenths: -1801 } },
          { ...initial, location: { ...origin, latitudeTenths: 901 } },
          { ...initial, location: { ...origin, latitudeTenths: "55" } },
          { ...initial, location: { ...origin, label: "do not echo" } },
          { ...initial, location: null, providerUrl: "https://example.test/" },
          { ...initial, unit: "kelvin" },
          { ...initial, version: 0.1 },
        ]) {
          const response = yield* http.execute(
            request.pipe(HttpClientRequest.bodyJsonUnsafe(payload)),
          );

          assert.equal(response.status, 400);
          assert.equal(yield* response.text, '{"_tag":"InvalidWeatherSettings"}');
        }

        const raw = yield* http.get("/api/weather/settings");

        assert.equal(raw.headers["cache-control"], "no-store");
        assert.deepEqual(yield* raw.json, {
          version: 0,
          unit: "celsius",
          location: null,
          canConfigure: true,
        });
        assert.equal((yield* http.get("/api/weather")).headers["cache-control"], "no-store");
      }),
    );

    it.effect("coalesces reads, converts units, backs off and ages out a stale result", () =>
      Effect.gen(function* () {
        const { weather } = yield* HttpApiClient.make(FridgedoorApi);
        const fixture = yield* Fixture;
        const started = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();

        yield* Ref.set(
          fixture.reply,
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Deferred.await(release)),
            Effect.as(observation),
          ),
        );
        yield* weather.updateSettings({ payload: { ...initial, unit: "fahrenheit" } });

        const requests = yield* Effect.all([weather.get(), weather.get(), weather.get()], {
          concurrency: 3,
        }).pipe(Effect.forkChild);

        yield* Deferred.await(started);
        yield* Deferred.succeed(release, undefined);

        const [first, second, third] = yield* Fiber.join(requests);

        assert.deepEqual(first, {
          ...observation,
          status: "fresh",
          attribution: { ...weatherAttribution, convertedToFahrenheit: true },
          version: 1,
          unit: "fahrenheit",
          temperature: 59.7,
          daily: { high: 62.6, low: 53.6 },
          fetchedAt: "1970-01-01T00:00:00Z",
        });
        assert.deepEqual(second, first);
        assert.deepEqual(third, first);
        assert.deepEqual(fixture.calls, [origin]);
        yield* TestClock.adjust("14 minutes");
        assert.deepEqual(yield* weather.get(), first);
        assert.lengthOf(fixture.calls, 1);

        yield* Ref.set(fixture.reply, Effect.fail(new WeatherProviderError()));
        yield* TestClock.adjust("1 minute");

        const stale = { ...first, status: "stale" };

        assert.deepEqual(yield* weather.get(), stale);
        assert.deepEqual(yield* weather.get(), stale);
        assert.lengthOf(fixture.calls, 2);
        yield* TestClock.adjust("45 minutes");
        assert.deepEqual(yield* weather.get(), { status: "unavailable", version: 1 });
        assert.lengthOf(fixture.calls, 3);
      }),
    );

    it.effect("drops a forecast that finishes after its location is cleared and replaced", () =>
      Effect.gen(function* () {
        const { weather } = yield* HttpApiClient.make(FridgedoorApi);
        const fixture = yield* Fixture;
        const started = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();

        yield* Ref.set(
          fixture.reply,
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Deferred.await(release)),
            Effect.as(observation),
          ),
        );
        yield* weather.updateSettings({ payload: initial });

        const pending = yield* weather.get().pipe(Effect.forkChild);

        yield* Deferred.await(started);
        yield* weather.updateSettings({ payload: { ...initial, version: 1, location: null } });
        yield* weather.updateSettings({
          payload: { ...initial, version: 2, location: otherLocation },
        });
        yield* Deferred.succeed(release, undefined);

        assert.deepEqual(yield* Fiber.join(pending), { status: "unavailable", version: 3 });
        assert.deepEqual(yield* weather.get(), { status: "unavailable", version: 3 });
        assert.deepEqual(fixture.calls, [origin]);

        const replacement = { ...observation, temperature: 22, daily: null };

        yield* Ref.set(fixture.reply, Effect.succeed(replacement));
        yield* TestClock.adjust("1 minute");
        assert.deepEqual(yield* weather.get(), {
          ...replacement,
          status: "fresh",
          attribution: { ...weatherAttribution, convertedToFahrenheit: false },
          version: 3,
          unit: "celsius",
          fetchedAt: "1970-01-01T00:01:00Z",
        });
        assert.deepEqual(fixture.calls, [origin, otherLocation]);
      }),
    );

    it.effect("times out an unresponsive provider and does not retry within the rate limit", () =>
      Effect.gen(function* () {
        const { weather } = yield* HttpApiClient.make(FridgedoorApi);
        const fixture = yield* Fixture;
        const started = yield* Deferred.make<void>();
        const stopped = yield* Deferred.make<void>();

        yield* Ref.set(
          fixture.reply,
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Effect.never),
            Effect.ensuring(Deferred.succeed(stopped, undefined)),
          ),
        );
        yield* weather.updateSettings({ payload: initial });

        const pending = yield* weather.get().pipe(Effect.forkChild);

        yield* Deferred.await(started);
        yield* TestClock.adjust("4 seconds");

        assert.deepEqual(yield* Fiber.join(pending), { status: "unavailable", version: 1 });
        assert.isTrue(yield* Deferred.isDone(stopped));
        assert.deepEqual(yield* weather.get(), { status: "unavailable", version: 1 });
        assert.deepEqual(fixture.calls, [origin]);
      }),
    );
  });

  layer(disabled.pipe(Layer.provideMerge(database), Layer.provideMerge(NodeHttpServer.layerTest)))(
    `${dialect} with weather off`,
    (it) => {
      it.effect("keeps the public/default runtime off and hides previously saved locations", () =>
        Effect.gen(function* () {
          const { weather } = yield* HttpApiClient.make(FridgedoorApi);

          assert.deepEqual(yield* weather.get(), { status: "disabled", version: 0 });
          assert.deepEqual(yield* weather.getSettings(), {
            version: 0,
            location: null,
            unit: "celsius",
            canConfigure: false,
          });
          assert.instanceOf(
            yield* weather.updateSettings({ payload: initial }).pipe(Effect.flip),
            WeatherConfigurationDisabled,
          );

          const sql = yield* SqlClient.SqlClient;

          yield* sql`
            UPDATE ${sql(weatherSettingsTable)}
            SET version = 1, latitude_tenths = ${origin.latitudeTenths},
              longitude_tenths = ${origin.longitudeTenths}
            WHERE id = 1
          `;

          assert.deepEqual(yield* weather.getSettings(), {
            version: 1,
            location: null,
            unit: "celsius",
            canConfigure: false,
          });
          assert.deepEqual(yield* weather.get(), { status: "disabled", version: 1 });
          assert.deepEqual(
            yield* weather.updateSettings({
              payload: { version: 1, location: null, unit: "celsius" },
            }),
            { version: 2, location: null, unit: "celsius", canConfigure: false },
          );
        }),
      );
    },
  );
}
