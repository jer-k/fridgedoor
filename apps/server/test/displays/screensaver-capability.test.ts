import { assert, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { WorkerFeedPolicy } from "../../src/cloudflare/feed-policy.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { nodePrivatePhotos } from "../../src/node/private-photos.ts";

const id = "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a";

const siblingId = "57d50bb1-9ba7-48d9-a720-b32fc9f48f32";

const screensaverPath = `/api/displays/${id}/screensaver`;

const capabilityPath = `${screensaverPath}/capability`;

const optIn = { FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED: "true" };

const settings = { version: 0, enabled: true, idleSeconds: 420, slideSeconds: 45 };

const start = Effect.fnUntraced(function* (
  env: Readonly<Record<string, string>>,
  worker = false,
  url = ":memory:",
) {
  const platform = Layer.mergeAll(
    layerUrl(url),
    SyncScheduler.layer({
      concurrency: 2,
      start: () => Effect.void,
      reschedule: () => Effect.void,
    }),
    FetchHttpClient.layer,
    worker ? WorkerFeedPolicy : IcsFeedPolicyLive,
  );

  const server = HttpRouter.toWebHandler(
    apiLayer(platform).pipe(
      Layer.provide(worker ? Layer.empty : nodePrivatePhotos(env)),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
    ),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(server.dispose));

  return (path: string, init?: RequestInit) =>
    Effect.promise(() => server.handler(new Request(`http://household.example.test${path}`, init)));
});

const readCapability = Effect.fnUntraced(function* (response: Response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");

  return yield* Effect.promise(() => response.json());
});

it.effect("returns uncached operator permission and the requested display's current revision", () =>
  Effect.gen(function* () {
    const request = yield* start(optIn);

    const expected = { id, version: 0, enabled: false, privatePhotosAllowed: true };
    assert.deepEqual(yield* readCapability(yield* request(capabilityPath)), expected);

    const write = (payload: typeof settings) =>
      request(screensaverPath, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });

    const accepted = yield* write(settings);
    assert.equal(accepted.status, 200);
    assert.deepEqual(yield* Effect.promise(() => accepted.json()), { ...settings, id, version: 1 });
    assert.deepEqual(yield* readCapability(yield* request(capabilityPath)), {
      ...expected,
      version: 1,
      enabled: true,
    });

    const siblingPath = `/api/displays/${siblingId}/screensaver/capability`;
    assert.deepEqual(yield* readCapability(yield* request(siblingPath)), {
      ...expected,
      id: siblingId,
    });

    assert.equal((yield* write({ ...settings, version: 1, enabled: false })).status, 200);
    assert.deepEqual(yield* readCapability(yield* request(capabilityPath)), {
      ...expected,
      version: 2,
    });

    const invalidId = yield* request("/api/displays/browser/screensaver/capability");
    assert.equal(invalidId.status, 400);
    assert.equal(invalidId.headers.get("cache-control"), "no-store");
  }),
);

it.effect("revokes operator permission on restart without changing the saved display", () =>
  Effect.gen(function* () {
    const directory = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-capability-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
    );

    const url = join(directory, "household.sqlite");
    const saved = { id, version: 1, enabled: true };

    yield* Effect.scoped(
      Effect.gen(function* () {
        const request = yield* start(optIn, false, url);

        const response = yield* request(screensaverPath, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(settings),
        });

        assert.equal(response.status, 200);
        assert.deepEqual(yield* readCapability(yield* request(capabilityPath)), {
          ...saved,
          privatePhotosAllowed: true,
        });
      }),
    );

    const request = yield* start({}, false, url);
    assert.deepEqual(yield* readCapability(yield* request(capabilityPath)), {
      ...saved,
      privatePhotosAllowed: false,
    });
  }),
);

const denialCases: ReadonlyArray<{
  name: string;
  env: Readonly<Record<string, string>>;
  worker?: boolean;
}> = [
  { name: "omitted opt-in", env: {} },
  { name: "explicit false", env: { FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED: "false" } },
  { name: "nonliteral opt-in", env: { FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED: "TRUE" } },
  { name: "demo mode", env: { ...optIn, FRIDGEDOOR_DEMO_DATA: "true" } },
  { name: "invalid demo configuration", env: { ...optIn, FRIDGEDOOR_DEMO_DATA: "yes" } },
  { name: "Node test mode", env: { ...optIn, NODE_ENV: "test" } },
  { name: "an empty CI marker", env: { ...optIn, CI: "" } },
  { name: "CI", env: { ...optIn, CI: "true" } },
  { name: "Vitest", env: { ...optIn, VITEST: "true" } },
  { name: "Playwright", env: { ...optIn, TEST_WORKER_INDEX: "0" } },
  {
    name: "a Playwright base URL",
    env: { ...optIn, PLAYWRIGHT_TEST_BASE_URL: "http://localhost" },
  },
  { name: "the E2E suite", env: { ...optIn, E2E_SUITE: "app" } },
  { name: "a test database", env: { ...optIn, TEST_DATABASE_URL: "test" } },
  { name: "a Worker with the Node config value present", env: optIn, worker: true },
];

for (const { name, env, worker } of denialCases) {
  it.effect(`denies private photo permission with ${name}`, () =>
    Effect.gen(function* () {
      const request = yield* start(env, worker);

      assert.deepEqual(yield* readCapability(yield* request(capabilityPath)), {
        id,
        version: 0,
        enabled: false,
        privatePhotosAllowed: false,
      });
    }),
  );
}
