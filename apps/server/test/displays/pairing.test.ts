import { createHash } from "node:crypto";
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { PairingChallenge } from "@fridgedoor/domain/display-pairing";
import { defaultDisplayDetails } from "@fridgedoor/domain/displays";
import { Clock, ConfigProvider, Effect, Layer, Logger, Redacted, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const protectedMode = {
  FRIDGEDOOR_ADMIN_EMAIL: "admin@example.test",
  FRIDGEDOOR_ADMIN_PASSWORD: "synthetic-password",
};

const header = { "x-fridgedoor-admin": "1" };

const admin = {
  ...header,
  authorization: `Basic ${btoa("admin@example.test:synthetic-password")}`,
};

const api = (headers: Record<string, string>) =>
  HttpApiClient.make(FridgedoorApi, {
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
  });

const id = SecureRandom.uuidV4Unsafe();

const proof = { id, token: Redacted.make("a".repeat(64)) };

const other = { id, token: Redacted.make("b".repeat(64)) };

const name = "Kitchen wall";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

function testServer(
  url: string,
  config: Record<string, string> = protectedMode,
  capture?: (message: string) => void,
) {
  let current = 1_700_000_000_000;

  const clock = Layer.unwrap(
    Effect.gen(function* () {
      const base = yield* Clock.Clock;
      const nanos = () => BigInt(current) * 1_000_000n;

      const clock: Clock.Clock = {
        sleep: (duration) => base.sleep(duration),
        monotonicTimeNanos: base.monotonicTimeNanos,
        monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
        currentTimeMillis: Effect.sync(() => current),
        currentTimeMillisUnsafe: () => current,
        currentTimeNanos: Effect.sync(nanos),
        currentTimeNanosUnsafe: nanos,
      };

      return HttpRouter.serve(
        apiLayer(scheduler).pipe(Layer.provide(Layer.succeed(Clock.Clock, clock))),
        {
          disableListenLog: true,
          disableLogger: capture === undefined,
          middleware: Effect.provideService(Clock.Clock, clock),
        },
      );
    }),
  );

  return {
    server: clock.pipe(
      Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
      Layer.provideMerge(NodeHttpServer.layerTest),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(config))),
      Layer.provide(
        Logger.layer([Logger.make((entry) => capture?.(Logger.formatJson.log(entry)))]),
      ),
    ),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", database: Effect.succeed(":memory:") },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Display pairing on $dialect", ({ database }) => {
  it.effect(
    "requires a deliberate request, challenges only on admin entry and keeps validation errors private",
    () =>
      Effect.gen(function* () {
        const { server } = testServer(yield* database);
        yield* Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;

          const post = (
            path: string,
            body: Record<string, string | boolean>,
            headers: Record<string, string>,
          ) =>
            client.execute(
              HttpClientRequest.post(path).pipe(
                HttpClientRequest.setHeaders(headers),
                HttpClientRequest.bodyJsonUnsafe(body),
              ),
            );

          const start = "/api/display-pairing/start";
          const request = { id, token: Redacted.value(proof.token), rotate: false };
          const list = yield* client.get("/api/admin/displays");
          assert.equal(list.status, 401);
          assert.isUndefined(list.headers["www-authenticate"]);
          assert.equal(list.headers["cache-control"], "no-store");

          for (const headers of [
            {},
            { ...header, origin: "https://other.example.test" },
            { ...header, "sec-fetch-site": "cross-site" },
          ])
            assert.equal((yield* post(start, request, headers)).status, 403);

          for (const fn of [
            HttpClientRequest.post("/api/admin/displays/approve"),
            HttpClientRequest.put("/api/admin/displays"),
            HttpClientRequest.post("/api/admin/displays/unlink"),
          ]) {
            const denied = yield* client.execute(HttpClientRequest.setHeaders(fn, header));
            assert.equal(denied.status, 401);
            assert.isUndefined(denied.headers["www-authenticate"]);
            assert.equal(
              (yield* client.execute(
                HttpClientRequest.setHeaders(fn, {
                  ...admin,
                  origin: "https://other.example.test",
                }),
              )).status,
              403,
            );
          }

          const invalid = yield* post(start, { ...request, extra: "unexpected" }, header);
          assert.equal(invalid.status, 400);
          assert.notInclude(yield* invalid.text, request.token);

          const invalidApproval = yield* post(
            "/api/admin/displays/approve",
            { code: request.token, name },
            admin,
          );

          assert.equal(invalidApproval.status, 400);
          assert.notInclude(yield* invalidApproval.text, request.token);
          const issued = yield* post(start, request, header);
          assert.equal(issued.status, 200);
          assert.equal(issued.headers["cache-control"], "no-store");
          assert.notInclude(yield* issued.text, request.token);
        }).pipe(Effect.provide(server));
      }),
  );

  it.effect("keeps pairing secrets out of public responses, errors and HTTP logs", () =>
    Effect.gen(function* () {
      const logs: string[] = [];

      const { server } = testServer(yield* database, protectedMode, (message) =>
        logs.push(message),
      );

      yield* Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;
        const token = Redacted.value(proof.token);
        const request = { id, token };

        const wall = (action: string, payload: Record<string, string | boolean | number>) =>
          client.execute(
            HttpClientRequest.post(`/api/display-pairing/${action}`).pipe(
              HttpClientRequest.setHeaders(header),
              HttpClientRequest.bodyJsonUnsafe(payload),
            ),
          );

        const phone = (
          action: "approve" | "unlink",
          payload: Record<string, string | boolean | number>,
        ) =>
          client.execute(
            HttpClientRequest.post(`/api/admin/displays/${action}`).pipe(
              HttpClientRequest.setHeaders(admin),
              HttpClientRequest.bodyJsonUnsafe(payload),
            ),
          );

        const issued = yield* wall("start", { ...request, rotate: false });
        const rotated = yield* wall("start", { ...request, rotate: true });

        const decode = Schema.decodeUnknownEffect(
          Schema.fromJsonString(Schema.toCodecJson(PairingChallenge)),
        );

        const issuedBody = yield* issued.text;
        const rotatedBody = yield* rotated.text;
        const first = Redacted.value((yield* decode(issuedBody)).code);
        const code = Redacted.value((yield* decode(rotatedBody)).code);
        const digest = (value: string) => createHash("sha256").update(value).digest("hex");

        const replies = [
          yield* wall("status", request),
          yield* wall("status", { ...request, token: Redacted.value(other.token) }),
          yield* wall("start", { ...request, token: Redacted.value(other.token), rotate: false }),
          yield* phone("approve", { name, code, unexpected: token }),
          yield* phone("approve", { name, code }),
          yield* phone("approve", { name, code }),
          yield* client.execute(
            HttpClientRequest.get("/api/admin/displays").pipe(HttpClientRequest.setHeaders(admin)),
          ),
        ];

        assert.deepEqual(
          replies.map(({ status }) => status),
          [200, 200, 409, 400, 200, 409, 200],
        );
        const { namedDisplays } = yield* api(admin);
        const [link] = yield* namedDisplays.list();
        assert.isDefined(link);

        if (link === undefined) return;

        replies.push(
          yield* client.execute(
            HttpClientRequest.put("/api/admin/displays").pipe(
              HttpClientRequest.setHeaders(admin),
              HttpClientRequest.bodyJsonUnsafe({
                linkId: link.linkId,
                revision: link.revision,
                name: "Hall",
                preferences: { ...defaultDisplayDetails, version: link.preferences.version },
              }),
            ),
          ),
          yield* wall("unlink", { ...request, linkId: link.linkId }),
          yield* phone("unlink", { linkId: link.linkId, revision: link.revision }),
        );
        assert.deepEqual(
          replies.slice(-3).map(({ status }) => status),
          [200, 204, 409],
        );
        const responses = yield* Effect.forEach(replies, (reply) => reply.text);
        const publicOutput = [...responses, ...logs].join("\n");
        assert.isNotEmpty(logs);

        for (const secret of [
          token,
          digest(token),
          digest(code),
          digest(first),
          Redacted.value(other.token),
        ])
          assert.isFalse(
            [publicOutput, issuedBody, rotatedBody].some((value) => value.includes(secret)),
          );

        for (const secret of [first, code]) assert.isFalse(publicOutput.includes(secret));
      }).pipe(Effect.provide(server));
    }),
  );

  it.effect(
    "serializes approval, rejects stale links and preference versions, and retains preferences across both unlinks",
    () =>
      Effect.gen(function* () {
        const { server, advance } = testServer(yield* database);
        yield* Effect.gen(function* () {
          const { displayPairing: wall, displays } = yield* api(header);
          const { namedDisplays: phone } = yield* api(admin);
          const first = yield* wall.start({ payload: { ...proof, rotate: false } });

          const { code, expiresAt, remainingMs } = yield* wall.start({
            payload: { ...proof, rotate: true },
          });

          assert.equal(remainingMs, 300_000);
          assert.equal(
            (yield* Effect.flip(wall.start({ payload: { ...other, rotate: false } })))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* wall.status({ payload: other }), { state: "unlinked" });
          assert.deepEqual(yield* wall.status({ payload: proof }), {
            state: "pending",
            expiresAt,
            remainingMs,
          });
          assert.deepEqual(yield* phone.list(), []);
          assert.equal(
            (yield* Effect.flip(phone.approve({ payload: { code: first.code, name } })))._tag,
            "Conflict",
          );
          const raw = Redacted.value(code);
          assert.match(raw, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/u);
          const pasted = Redacted.make(` ${raw.slice(0, 4).toLowerCase()} - ${raw.slice(4)} `);

          const approve = phone.approve({
            payload: { code: pasted, name },
            responseMode: "response-only",
          });

          const pair = yield* Effect.all([approve, approve], { concurrency: 2 });
          assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
          assert.equal((yield* approve).status, 409);
          const [original] = yield* phone.list();
          assert.isDefined(original);
          assert.notInclude(JSON.stringify(original), raw);
          assert.notInclude(JSON.stringify(original), Redacted.value(proof.token));
          const { linkId, revision, lastSeen } = original;
          assert.deepEqual(original.preferences, { id, version: 0, ...defaultDisplayDetails });

          for (const payload of [proof, other])
            assert.equal(
              (yield* Effect.flip(wall.start({ payload: { ...payload, rotate: true } })))._tag,
              "Conflict",
            );
          assert.equal(
            (yield* Effect.flip(wall.unlink({ payload: { ...other, linkId } })))._tag,
            "Conflict",
          );
          advance(59_999);
          assert.deepEqual(yield* wall.status({ payload: proof }), {
            state: "linked",
            linkId,
            name,
          });
          assert.deepEqual(yield* phone.list(), [original]);
          advance(1);
          yield* wall.status({ payload: proof });
          assert.deepEqual(yield* phone.list(), [{ ...original, lastSeen: lastSeen + 60_000 }]);

          const preferences = {
            version: 0,
            launch: "calendar" as const,
            density: "wall" as const,
            wallIdleReturn: true,
          };

          const local = yield* displays.update({ params: { id }, payload: preferences });
          const payload = { name: "Den", linkId, revision, preferences };
          assert.equal((yield* Effect.flip(phone.update({ payload })))._tag, "Conflict");
          assert.deepEqual(yield* phone.list(), [
            { ...original, lastSeen: lastSeen + 60_000, preferences: local },
          ]);
          const remote = { ...preferences, version: local.version, launch: "today" as const };
          const saved = yield* phone.update({ payload: { ...payload, preferences: remote } });
          assert.equal(saved.revision, revision + 1);
          assert.equal(saved.preferences.version, local.version + 1);
          assert.deepEqual(yield* displays.get({ params: { id } }), saved.preferences);
          assert.equal(
            (yield* Effect.flip(phone.unlink({ payload: { linkId, revision } })))._tag,
            "Conflict",
          );
          yield* phone.unlink({ payload: { linkId, revision: saved.revision } });
          assert.deepEqual(yield* wall.status({ payload: proof }), { state: "unlinked" });
          assert.equal(
            (yield* Effect.flip(wall.start({ payload: { ...proof, rotate: true } })))._tag,
            "Conflict",
          );
          const replacement = yield* wall.start({ payload: { ...other, rotate: false } });
          const next = yield* phone.approve({ payload: { name, code: replacement.code } });
          assert.notEqual(next.linkId, linkId);
          assert.deepEqual(next.preferences, saved.preferences);
          assert.deepEqual(yield* wall.status({ payload: proof }), { state: "unlinked" });

          const edit = {
            ...payload,
            preferences: { ...preferences, version: next.preferences.version },
          };

          assert.equal((yield* Effect.flip(phone.update({ payload: edit })))._tag, "Conflict");
          assert.equal(
            (yield* Effect.flip(wall.unlink({ payload: { ...other, linkId } })))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* phone.list(), [next]);
          yield* wall.unlink({ payload: { ...other, linkId: next.linkId } });
          assert.deepEqual(yield* phone.list(), []);
          assert.deepEqual(yield* displays.get({ params: { id } }), saved.preferences);
        }).pipe(Effect.provide(server));
      }),
  );

  it.effect("expires at five minutes, counts misses and bounds pending display IDs", () =>
    Effect.gen(function* () {
      const { server, advance } = testServer(yield* database, { FRIDGEDOOR_ADMIN_DEMO: "true" });
      yield* Effect.gen(function* () {
        const { displayPairing: wall, namedDisplays: phone } = yield* api(header);
        const { code } = yield* wall.start({ payload: { ...proof, rotate: false } });
        advance(299_999);
        assert.equal((yield* wall.status({ payload: proof })).state, "pending");
        advance(1);
        assert.deepEqual(yield* wall.status({ payload: proof }), { state: "unlinked" });
        const expired = Effect.flip(phone.approve({ payload: { code, name } }));

        for (let n = 0; n < 10; n++) assert.equal((yield* expired)._tag, "Conflict");
        assert.equal((yield* expired)._tag, "PairingLimited");
        advance(-120_000);
        assert.equal(
          (yield* Effect.flip(
            phone.approve({ payload: { code: Redacted.make("INVALID1"), name } }),
          ))._tag,
          "Conflict",
        );
        advance(180_000);
        assert.equal((yield* expired)._tag, "Conflict");

        const begin = () =>
          wall.start({ payload: { ...proof, rotate: false, id: SecureRandom.uuidV4Unsafe() } });

        const slot = { ...proof, rotate: false, id: SecureRandom.uuidV4Unsafe() };
        yield* wall.start({ payload: slot });

        for (let n = 0; n < 2; n++) {
          for (let m = n === 0 ? 1 : 0; m < 16; m++) yield* begin();
          assert.equal((yield* Effect.flip(begin()))._tag, "PairingLimited");
          advance(60_000);
        }

        for (let m = 0; m < 16; m++)
          assert.equal((yield* Effect.flip(begin()))._tag, "PairingLimited");
        assert.equal(
          (yield* Effect.flip(wall.start({ payload: { ...slot, rotate: true } })))._tag,
          "PairingLimited",
        );
        advance(240_000);
        yield* begin();
      }).pipe(Effect.provide(server));
    }),
  );
});

for (const env of [
  {},
  { FRIDGEDOOR_ADMIN_DEMO: "true", FRIDGEDOOR_ADMIN_EMAIL: "missing@example.test" },
])
  it.effect(
    "denies pairing with " +
      (env.FRIDGEDOOR_ADMIN_DEMO ? "incomplete credentials" : "administration disabled"),
    () =>
      Effect.gen(function* () {
        const { displayPairing, namedDisplays } = yield* api(admin);
        assert.equal(
          (yield* Effect.flip(displayPairing.start({ payload: { ...proof, rotate: false } })))._tag,
          "AdminForbidden",
        );
        assert.equal((yield* Effect.flip(namedDisplays.list()))._tag, "AdminForbidden");
      }).pipe(Effect.provide(testServer(":memory:", env).server)),
  );
