import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { SyncScheduler } from "../src/sync-scheduler.ts";

it.effect("runs due polls before reporting the earliest remaining attempt", () =>
  Effect.gen(function* () {
    const scheduler = yield* SyncScheduler;
    let next = "1970-01-01T00:00:00.000Z";
    yield* scheduler.register({
      name: "first feed",
      due: (now) => Effect.succeed(next <= now ? ["first"] : []),
      poll: () =>
        Effect.sync(() => {
          next = "1970-01-01T00:01:00.000Z";
        }),
      next: Effect.sync(() => next),
    });
    yield* scheduler.register({
      name: "second feed",
      due: () => Effect.succeed([]),
      poll: () => Effect.void,
      next: Effect.succeed("1970-01-01T00:00:30.000Z"),
    });

    assert.strictEqual(yield* scheduler.runStep, 30_000);
    assert.strictEqual(Date.parse(next), 60_000);
  }).pipe(
    Effect.provide(
      SyncScheduler.layer({ start: () => Effect.void, reschedule: () => Effect.void }),
    ),
  ),
);
