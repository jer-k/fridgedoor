import { TaskStore } from "../../src/tasks/store.ts";
import { assert, describe, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import type { Observation } from "everystate";
import { timeZone } from "../allowances/allowances-fixture.ts";
import { completion, cutoff, databases, fixture, slot } from "./departure-fixture.ts";
import { checkTrace } from "./departure-spec.ts";

describe.each(databases)("Departure completion conformance on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("matches canonical writes, stale observations and a lost response", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const tasks = yield* TaskStore;
        yield* f.link();
        const base = yield* f.publications;
        const versions: Array<string | null> = [null];
        const ids: Array<string> = [];
        const trace: Observation[] = [];

        function versionIndex(version: string | null) {
          if (!versions.includes(version)) versions.push(version);

          return versions.indexOf(version);
        }

        const observe = Effect.fnUntraced(function* (
          action?: string,
          params?: Observation["params"],
          state?: Observation["state"],
        ) {
          const [item] = (yield* f.read()).items;
          assert.isDefined(item);

          const [occurrence] = yield* tasks
            .occurrences({
              from: "2026-01-01T00:00:00Z",
              to: "2026-01-02T00:00:00Z",
              timeZone,
            })
            .pipe(f.withClock);

          assert.isDefined(occurrence);
          const [taskSlot] = occurrence.slots;
          assert.isDefined(taskSlot);

          trace.push({
            ...(action !== undefined && { action }),
            ...(params !== undefined && { params }),
            state: {
              slot: taskSlot.status === "late" ? "pending" : taskSlot.status,
              checklist: item.status,
              version: versionIndex(item.slotVersion),
              publications: (yield* f.publications) - base,
              ...state,
            },
          });
        });

        const check = Effect.fnUntraced(function* ({
          key,
          request,
        }: ReturnType<typeof completion>) {
          if (!ids.includes(request.operationId)) ids.push(request.operationId);

          const result = yield* f.preparation
            .setCompletion(key, request)
            .pipe(f.withClock, Effect.result);

          if (Result.isFailure(result)) assert.strictEqual(result.failure._tag, "Conflict");
          yield* observe(
            "Check",
            [
              ids.indexOf(request.operationId) + 1,
              versionIndex(request.observed.slotVersion),
              request.status,
            ],
            Result.isSuccess(result)
              ? { outcome: "ok", returned: versionIndex(result.success.slotVersion) }
              : { outcome: "conflict" },
          );
        });

        yield* observe();
        const done = completion(yield* f.read(), "done");
        yield* tasks.complete({ ...slot, status: "done" }, timeZone).pipe(f.withClock);
        yield* observe("Task", ["done"]);
        yield* tasks.complete({ ...slot, status: "done" }, timeZone).pipe(f.withClock);
        yield* observe("Task", ["done"]);
        yield* tasks.undo(slot, timeZone).pipe(f.withClock);
        yield* observe("Task", ["pending"]);
        yield* check(done);
        const latest = completion(yield* f.read(), "done");
        yield* check(latest);
        yield* check({
          ...latest,
          request: { ...latest.request, observed: done.request.observed },
        });
        yield* f.at(cutoff);
        yield* observe("Depart");
        yield* check(latest);
        yield* check(done);

        yield* Effect.promise(() => checkTrace("Completion", trace, 5, { outcome: "ok" }));
      }),
    );
  });
});
