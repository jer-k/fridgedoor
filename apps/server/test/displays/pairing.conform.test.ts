import { assert, describe, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import type { Observation } from "everystate";
import { databases, display, fixture, preferences, second } from "./pairing-fixture.ts";
import { checkTrace } from "./pairing-spec.ts";

describe.each(databases)("Pairing conformance on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "matches observed approvals, retry, preference conflict, edit and unlink",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();

          yield* Effect.gen(function* () {
            const trace: Observation[] = [];

            const observe = Effect.fnUntraced(function* (
              action: string | null,
              params: Observation["params"],
              observed: string,
            ) {
              const state = {
                prefs: [
                  (yield* f.displays.get(display.id)).version,
                  (yield* f.displays.get(second.id)).version,
                ],
                publications: yield* f.publications,
                observed,
              };

              const observation: Observation = { action, state };

              if (params !== undefined) observation.params = params;

              trace.push(observation);
            });

            yield* observe(null, undefined, "none");
            const first = yield* f.start();
            yield* observe("Start", [1, 1, false], "code");
            const other = yield* f.start(second);
            yield* observe("Start", [2, 1, false], "code");
            const linked = yield* f.approve(first.code);
            assert.equal(linked.preferences.id, display.id);
            yield* observe("Approve", undefined, "linked");
            const retry = yield* Effect.result(f.approve(first.code));
            yield* observe("Approve", undefined, Result.isFailure(retry) ? "conflict" : "linked");

            const saved = yield* f.pairing.update({ ...linked, name: "Office", preferences });
            yield* observe("Review", [1, 1, 1, 0, "edit"], "edit");

            const stale = yield* Effect.result(
              f.pairing.update({ ...saved, name: "Hall", preferences }),
            );

            yield* observe(
              "Review",
              [1, 1, 2, 0, "edit"],
              Result.isFailure(stale) ? "conflict" : "edit",
            );
            assert.deepEqual(yield* f.pairing.list, [saved]);

            yield* f.pairing.unlink(saved);
            yield* observe("Review", [1, 1, 2, 1, "unlink"], "unlink");
            yield* observe("Status", [1, 1], (yield* f.pairing.status(display)).state);
            const next = yield* f.approve(other.code);
            assert.equal(next.preferences.id, second.id);
            yield* observe("Approve", undefined, "linked");

            yield* Effect.promise(() => checkTrace("Link", trace, 7, { publications: 2 }));
          }).pipe(f.withClock);
        }),
      120_000,
    );
  });
});
