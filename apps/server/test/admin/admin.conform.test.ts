import { assert, describe, it } from "@effect/vitest";
import { AdminHousehold } from "@fridgedoor/domain/admin";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import type { Observation } from "everystate";
import {
  allowed,
  config,
  credentials,
  databases,
  observations,
  requests,
  server,
} from "./admin-fixture.ts";
import { checkTrace } from "./admin-spec.ts";

const adminRead = HttpClientRequest.get("/api/admin");

const household = Schema.decodeUnknownEffect(AdminHousehold);

describe.each(databases)("Admin name replay on $dialect", ({ database }) => {
  it.effect("serializes competing saves and replays only the last revision", () =>
    Effect.gen(function* () {
      const url = yield* database;
      const observed = observations();
      yield* Effect.gen(function* () {
        const send = yield* requests;

        const read = Effect.gen(function* () {
          const response = yield* send(adminRead, credentials);

          return yield* household(yield* response.json);
        });

        const put = (name: string, version: number) =>
          send(
            HttpClientRequest.put("/api/admin").pipe(
              HttpClientRequest.bodyJsonUnsafe({ name, version }),
            ),
            allowed,
          );

        const snapshot = Effect.map(read, ({ name, version }) => ({
          saved: name ?? "",
          version,
          publications: observed.publications,
        }));

        const trace: Observation[] = [{ state: { kind: "store", ...(yield* snapshot) } }];

        const record = Effect.fnUntraced(function* (
          name: string,
          version: number,
          response: Effect.Success<ReturnType<typeof put>>,
          lost = false,
        ) {
          assert.equal(response.headers["cache-control"], "no-store");
          const { status } = response;
          const state = yield* snapshot;
          const step = { action: "StoreSave", params: [name, version] };

          if (lost) {
            assert.equal(status, 200);
            yield* response.text;
            trace.push({ ...step, state: { ...state, outcome: "ok" } });
          } else if (status === 200) {
            const saved = yield* household(yield* response.json);
            assert.deepEqual(saved, { name: state.saved, version: state.version });
            trace.push({ ...step, state: { ...state, outcome: "ok", returned: saved.version } });
          } else {
            assert.equal(status, 409);
            trace.push({ ...step, state: { ...state, outcome: "conflict" } });
          }
        });

        const [a, c] = yield* Effect.all([put("A", 0), put("C", 0)], { concurrency: 2 });
        assert.deepEqual([a.status, c.status].sort(), [200, 409]);
        const [winner, loser] = a.status === 200 ? ["A", "C"] : ["C", "A"];
        yield* record(winner, 0, a.status === 200 ? a : c);
        yield* record(loser, 0, a.status === 200 ? c : a);
        yield* record("B", 1, yield* put("B", 1));
        yield* record(winner, 2, yield* put(winner, 2), true);
        yield* record(winner, 2, yield* put(winner, 2));
        yield* record(winner, 0, yield* put(winner, 0));

        const invalid = yield* put(" ", 3);
        assert.equal(invalid.status, 400);
        assert.equal(invalid.headers["cache-control"], "no-store");
        assert.deepEqual(yield* snapshot, { saved: winner, version: 3, publications: 3 });
        yield* Effect.promise(() => checkTrace("Name", trace, 6, { publications: 4 }));
      }).pipe(Effect.provide(server(url, config, observed)));
    }),
  );
});
