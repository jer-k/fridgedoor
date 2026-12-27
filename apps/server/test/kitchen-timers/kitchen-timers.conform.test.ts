import { describe, expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import { conform, init } from "everystate";
import { kitchenTimerDatabases, timer, timerFixture } from "./kitchen-timers-fixture.ts";
import { kitchenTimersSpec } from "./kitchen-timers-spec.ts";
import { kitchenTimerTrace, type TimerTraceEntry } from "./kitchen-timers-trace.ts";

describe.each(kitchenTimerDatabases)(
  "Kitchen timer store traces on $dialect",
  ({ fixtureLayer }) => {
    layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
      it.effect("conforms through competing requests, a lost resume and late deliveries", () =>
        Effect.gen(function* () {
          const f = yield* timerFixture;
          const start = f.timers.start(timer);
          const entries: TimerTraceEntry[] = [{ snapshot: yield* f.snapshot }];

          const record = Effect.fnUntraced(function* (
            action: string,
            params: unknown[],
            reply?: TimerTraceEntry["reply"],
          ) {
            const step = params.length === 0 ? { action } : { action, params };
            const snapshot = yield* f.snapshot;
            entries.push(reply === undefined ? { step, snapshot } : { step, snapshot, reply });
          });

          yield* record("Start", [1, 2], yield* start.pipe(Effect.result));
          const first = yield* f.timers.get(timer.id);
          yield* record("Capture", [1, "pause"]);
          const second = yield* f.timers.get(timer.id);
          yield* record("Capture", [2, "cancel"]);
          yield* f.advance(1);
          yield* record("Tick", []);

          yield* record(
            "Deliver",
            [1],
            yield* f.timers.pause(timer.id, first.timer.version).pipe(Effect.result),
          );
          const paused = yield* f.timers.get(timer.id);
          yield* record("Capture", [1, "resume"]);
          const resume = f.timers.resume(timer.id, paused.timer.version).pipe(Effect.result);
          yield* record("Deliver", [1], yield* resume);
          yield* record(
            "Deliver",
            [2],
            yield* f.timers.cancel(timer.id, second.timer.version).pipe(Effect.result),
          );
          yield* f.advance(1);
          yield* record("Tick", []);
          yield* record("Get", [], yield* f.timers.get(timer.id).pipe(Effect.result));
          yield* record("Deliver", [1], yield* resume);
          yield* record("Start", [1, 2], yield* start.pipe(Effect.result));

          const trace = kitchenTimerTrace(entries);
          expect(trace.flatMap(({ state }) => state?.["outcome"] ?? [])).toEqual([
            "ok",
            "ok",
            "ok",
            "conflict",
            "ok",
            "ok",
            "ok",
          ]);

          if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
          yield* Effect.promise(() => init());
          const spec = kitchenTimersSpec("Race");
          const accepted = conform({ ...spec, trace });
          expect(accepted.status, JSON.stringify({ accepted, trace }, null, 2)).toBe("conforms");
          expect(accepted.matched).toBe(trace.length);

          const line = trace.length - 1;

          for (const wrong of [{ changes: 4 }, { returned: { remaining: 1, "...": 0 } }]) {
            const corrupted = trace.map((entry, i) =>
              i === line ? { ...entry, state: { ...entry.state, ...wrong } } : entry,
            );

            const mismatch = conform({ ...spec, trace: corrupted });
            expect(mismatch.status).toBe("mismatch");
            expect(mismatch.line).toBe(line + 1);
          }
        }),
      );
    });
  },
);
