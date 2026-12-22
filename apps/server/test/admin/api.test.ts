import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { AdminRequired, AdminForbidden } from "@fridgedoor/domain/admin";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Member } from "@fridgedoor/domain/members";
import { ConfigProvider, Effect, Layer, Queue, Schema, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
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

const server = (url: string, config: Record<string, string>) =>
  HttpRouter.serve(apiLayer(scheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provide(layerUrl(url)),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown(config, { preserveEmptyStrings: true })),
    ),
  );

const email = "admin@example.test";

const password = "synthetic:pass word";

const basic = (user: string, secret: string) => `Basic ${btoa(`${user}:${secret}`)}`;

const config = { FRIDGEDOOR_ADMIN_EMAIL: email, FRIDGEDOOR_ADMIN_PASSWORD: password };

const demo = { FRIDGEDOOR_ADMIN_DEMO: "true" };

const header = { "x-fridgedoor-admin": "1" };

const credentials = { authorization: basic(email, password) };

const allowed = { ...header, ...credentials };

const name = { name: "Sunny House", version: 0 };

const initial = { name: null, version: 0 };

const person = { id: "ada", name: "Ada", colour: "blue" };

const zone = { timeZone: "America/Los_Angeles", version: 0 };

const writeName = HttpClientRequest.put("/api/admin").pipe(HttpClientRequest.bodyJsonUnsafe(name));

const add = HttpClientRequest.post("/api/members").pipe(HttpClientRequest.bodyJsonUnsafe(person));

const setZone = HttpClientRequest.put("/api/household/time-zone").pipe(
  HttpClientRequest.bodyJsonUnsafe(zone),
);

const requests = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;

  return (request: HttpClientRequest.HttpClientRequest, headers: Record<string, string> = {}) =>
    client.execute(HttpClientRequest.setHeaders(request, headers));
});

const access = Effect.fnUntraced(function* (mode: string) {
  const send = yield* requests;
  const response = yield* send(HttpClientRequest.get("/api/admin/access"));
  assert.equal(response.status, 200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.isUndefined(response.headers["www-authenticate"]);
  assert.deepEqual(yield* response.json, { mode });
});

describe("Administration configuration", () => {
  for (const [label, env] of [
    ["email only", { FRIDGEDOOR_ADMIN_EMAIL: email }],
    ["password only", { FRIDGEDOOR_ADMIN_PASSWORD: password }],
    ["blank", { FRIDGEDOOR_ADMIN_EMAIL: "", FRIDGEDOOR_ADMIN_PASSWORD: "" }],
    ["unusable address", { ...config, FRIDGEDOOR_ADMIN_EMAIL: "bad:user@example.test" }],
    ["whitespace", { ...config, FRIDGEDOOR_ADMIN_PASSWORD: "  " }],
  ] as const) {
    it.effect(`blocks even demo writes without prompting for ${label}`, () =>
      Effect.gen(function* () {
        const send = yield* requests;
        yield* access("misconfigured");

        for (const request of [HttpClientRequest.get("/api/admin"), writeName, add, setZone]) {
          const result = yield* send(request, allowed);
          assert.equal(result.status, 403);
          assert.isUndefined(result.headers["www-authenticate"]);
          assert.deepEqual(
            yield* result.json,
            Schema.encodeSync(AdminForbidden)(new AdminForbidden()),
          );
        }
      }).pipe(Effect.provide(server(":memory:", { ...demo, ...env }))),
    );
  }

  it.effect("seeding data alone leaves admin disabled and existing LAN writes available", () =>
    Effect.gen(function* () {
      const send = yield* requests;
      yield* access("disabled");

      for (const request of [HttpClientRequest.get("/api/admin"), writeName])
        assert.equal((yield* send(request, allowed)).status, 403);
      assert.equal((yield* send(add)).status, 201);
      assert.equal((yield* send(setZone)).status, 200);
    }).pipe(Effect.provide(server(":memory:", { FRIDGEDOOR_DEMO_DATA: "true" }))),
  );

  it.effect("opens administration only with an explicit demo opt-in", () =>
    Effect.gen(function* () {
      const send = yield* requests;
      yield* access("demo");
      assert.equal((yield* send(writeName)).status, 403);
      assert.equal((yield* send(writeName, header)).status, 200);
      assert.equal((yield* send(add)).status, 201);
      assert.equal((yield* send(setZone)).status, 200);
    }).pipe(Effect.provide(server(":memory:", demo))),
  );
});

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", database: Effect.succeed(":memory:") },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Household administration on $dialect", ({ database }) => {
  it.effect(
    "protects every direct write, keeps reads open and challenges only on admin entry",
    () =>
      Effect.gen(function* () {
        const url = yield* database;
        yield* Effect.gen(function* () {
          const send = yield* requests;
          yield* access("protected");
          const read = HttpClientRequest.get("/api/admin");

          for (const headers of [
            {},
            { authorization: basic("wrong@example.test", password) },
            { authorization: basic(email, "incorrect") },
            { authorization: "Basic %%%" },
          ]) {
            const denied = yield* send(read, headers);
            assert.equal(denied.status, 401);
            assert.equal(denied.headers["cache-control"], "no-store");
            assert.match(denied.headers["www-authenticate"] ?? "", /^Basic realm=/);
            assert.deepEqual(
              yield* denied.json,
              Schema.encodeSync(AdminRequired)(new AdminRequired()),
            );
          }

          const result = yield* send(read, credentials);
          assert.equal(result.headers["cache-control"], "no-store");
          assert.deepEqual(yield* result.json, initial);

          const deny = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
            for (const headers of [
              header,
              { ...header, authorization: basic(email, "incorrect") },
            ]) {
              const response = yield* send(request, headers);
              assert.equal(response.status, 401);
              assert.isUndefined(response.headers["www-authenticate"]);
              assert.deepEqual(
                yield* response.json,
                Schema.encodeSync(AdminRequired)(new AdminRequired()),
              );
            }

            for (const headers of [
              credentials,
              { ...allowed, origin: "https://other.example.test" },
              { ...allowed, origin: "null" },
              { ...allowed, "sec-fetch-site": "cross-site" },
            ])
              assert.equal((yield* send(request, headers)).status, 403);
          });

          yield* deny(writeName);
          yield* deny(setZone);
          yield* deny(add);

          const preflight = yield* send(HttpClientRequest.options("/api/admin"), {
            origin: "https://other.example.test",
            "access-control-request-method": "PUT",
            "access-control-request-headers": "x-fridgedoor-admin",
          });

          assert.isUndefined(preflight.headers["access-control-allow-origin"]);
          const api = yield* HttpApiClient.make(FridgedoorApi);
          assert.deepEqual(yield* api.members.list(), []);
          assert.deepEqual(yield* api.householdTimeZone.get(), { timeZone: null, version: 0 });
          assert.deepEqual(yield* (yield* send(read, credentials)).json, initial);
          const decode = Schema.decodeUnknownEffect(Member);
          const created = yield* decode(yield* (yield* send(add, allowed)).json);

          const edit = HttpClientRequest.put("/api/members/ada").pipe(
            HttpClientRequest.bodyJsonUnsafe({
              name: "Ada Rose",
              colour: "red",
              version: created.version,
            }),
          );

          yield* deny(edit);
          const updated = yield* decode(yield* (yield* send(edit, allowed)).json);
          const remove = HttpClientRequest.delete(`/api/members/ada?version=${updated.version}`);
          yield* deny(remove);
          assert.deepEqual(yield* api.members.get({ params: { memberId: "ada" } }), updated);
          assert.equal((yield* send(remove, allowed)).status, 204);
          assert.equal((yield* send(setZone, allowed)).status, 200);
          assert.deepEqual(yield* api.householdTimeZone.get(), { ...zone, version: 1 });
        }).pipe(Effect.provide(server(url, { ...demo, ...config })));
      }),
  );

  it.effect("rejects invalid names, serializes edits and publishes only committed changes", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* Effect.gen(function* () {
        const send = yield* requests;
        const api = yield* HttpApiClient.make(FridgedoorApi);
        const signals = yield* Queue.unbounded<string>();
        const stream = yield* api.changes.stream();
        yield* Stream.runForEach(stream, (signal) => Queue.offer(signals, signal)).pipe(
          Effect.forkScoped,
        );
        assert.equal(yield* Queue.take(signals), "ready");

        const save = (value: string, version = 0) =>
          send(
            HttpClientRequest.put("/api/admin").pipe(
              HttpClientRequest.bodyJsonUnsafe({ name: value, version }),
            ),
            allowed,
          );

        for (const invalid of ["", "   ", " padded ", "a".repeat(101)])
          assert.equal((yield* save(invalid)).status, 400);
        const responses = yield* Effect.all([save("First"), save("Second")], { concurrency: 2 });
        assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
        assert.equal(yield* Queue.take(signals), "changed");
        const first = responses[0].status === 200 ? "First" : "Second";
        assert.deepEqual(yield* (yield* save(first)).json, { name: first, version: 1 });
        assert.deepEqual(yield* (yield* save(first, 1)).json, { name: first, version: 1 });
        assert.equal((yield* save("Updated", 1)).status, 200);
        assert.equal(yield* Queue.take(signals), "changed");
        assert.equal((yield* save(first)).status, 409);
        assert.deepEqual(
          yield* (yield* send(HttpClientRequest.get("/api/admin"), credentials)).json,
          { name: "Updated", version: 2 },
        );
        assert.equal(yield* Queue.size(signals), 0);
      }).pipe(Effect.scoped, Effect.provide(server(url, config)));
    }),
  );
});
