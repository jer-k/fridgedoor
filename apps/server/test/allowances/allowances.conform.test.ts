import { assert, describe, expect, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import { conform, init, type Observation } from "everystate";
import {
  allowanceFixture,
  approval,
  confirmation,
  databases,
  settlement,
} from "./allowances-fixture.ts";
import { allowanceSpec } from "./allowances-spec.ts";
import { ledgerRecorder } from "./allowances-trace.ts";

const checkTrace = Effect.fnUntraced(function* (
  config: "Race" | "Redo" | "History",
  trace: Observation[],
) {
  expect(trace.flatMap(({ state }) => state?.["outcome"] ?? [])).toEqual(
    {
      Race: ["receipt", "receipt", "Conflict", "Conflict", "receipt"],
      Redo: ["Conflict", "receipt"],
      History: ["receipt", "receipt", "receipt"],
    }[config],
  );

  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  yield* Effect.promise(() => init());
  const spec = allowanceSpec(config);
  const result = conform({ ...spec, trace });
  expect(result.status, JSON.stringify({ result, trace }, null, 2)).toBe("conforms");
  expect(result.matched).toBe(trace.length);

  const delivered = trace.findIndex(({ action }) => action === "Deliver");

  const corrupted = trace.map((entry, i) =>
    i === delivered
      ? { ...entry, state: { ...entry.state, returned: { balance: 99, "...": 0 } } }
      : entry,
  );

  const mismatch = conform({ ...spec, trace: corrupted });
  expect(mismatch.status).toBe("mismatch");
  expect(mismatch.line).toBe(delivered + 1);
});

describe.each(databases)("Allowance ledger conformance on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("matches two reviews, a stale payment at the same balance, and a late receipt", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture(2);

        yield* Effect.gen(function* () {
          yield* f.earn();
          yield* f.earn(2);
          const { trace, observe } = ledgerRecorder(f, 2, yield* f.changes);
          yield* observe();
          const first = approval(1, yield* f.candidate());
          yield* observe({ action: "Observe", params: [1, "approve", 1] });
          const earn = Effect.result(f.allowance.approve(first));
          yield* observe({ action: "Deliver", params: [1, false] }, yield* earn);

          const payment = settlement(2, (yield* f.review).account);
          yield* observe({ action: "Observe", params: [2, "pay", 0] });
          const second = { ...approval(3, yield* f.candidate(2)), reason: "Declined" };
          yield* observe({ action: "Observe", params: [3, "decline", 2] });
          yield* observe(
            { action: "Deliver", params: [3, false] },
            yield* Effect.result(f.allowance.decline(second)),
          );
          yield* observe(
            { action: "Deliver", params: [2, false] },
            yield* Effect.result(f.allowance.markPaid(payment)),
          );
          yield* observe(
            { action: "Deliver", params: [1, true] },
            yield* Effect.result(
              f.allowance.approve({
                ...first,
                selections: first.selections.map((selection) => ({
                  ...selection,
                  version: "other",
                })),
              }),
            ),
          );
          yield* observe({ action: "Deliver", params: [1, false] }, yield* earn);

          yield* checkTrace("Race", trace);
        }).pipe(f.withClock);
      }),
    );

    it.effect("matches an approval reviewed before the chore was undone and completed again", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture(2);

        yield* Effect.gen(function* () {
          yield* f.earn();
          yield* f.earn(2);
          const { trace, observe } = ledgerRecorder(f, 2, yield* f.changes);
          yield* observe();
          const stale = approval(1, yield* f.candidate());
          yield* observe({ action: "Observe", params: [1, "approve", 1] });
          yield* f.undo();
          yield* observe({ action: "Undo", params: [1] });
          yield* f.earn();
          yield* observe({ action: "Redo", params: [1] });
          yield* observe(
            { action: "Deliver", params: [1, false] },
            yield* Effect.result(f.allowance.approve(stale)),
          );

          const fresh = approval(2, yield* f.candidate());
          yield* observe({ action: "Observe", params: [2, "approve", 1] });
          yield* observe(
            { action: "Deliver", params: [2, false] },
            yield* Effect.result(f.allowance.approve(fresh)),
          );
          yield* checkTrace("Redo", trace);
        }).pipe(f.withClock);
      }),
    );

    it.effect("matches a decline and two linked reversals in the same millisecond", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture(2);

        yield* Effect.gen(function* () {
          yield* f.earn();
          yield* f.earn(2);
          const { trace, observe } = ledgerRecorder(f, 2, yield* f.changes);
          yield* observe();
          const request = { ...approval(1, yield* f.candidate()), reason: "Already covered" };
          yield* observe({ action: "Observe", params: [1, "decline", 1] });
          const declined = yield* f.allowance.decline(request);
          yield* observe({ action: "Deliver", params: [1, false] }, Result.succeed(declined));

          const offset = declined.entries[1];
          assert.isDefined(offset);
          yield* observe({ action: "Observe", params: [2, "correct", 2] });

          const restored = yield* f.allowance.correct({
            ...confirmation(2),
            entryId: offset.id,
            reason: "Restore",
          });

          yield* observe({ action: "Deliver", params: [2, false] }, Result.succeed(restored));

          const tip = restored.entries[0];
          assert.isDefined(tip);
          yield* observe({ action: "Observe", params: [3, "correct", 3] });
          yield* observe(
            { action: "Deliver", params: [3, false] },
            yield* Effect.result(
              f.allowance.correct({ ...confirmation(3), entryId: tip.id, reason: "Reverse again" }),
            ),
          );
          yield* checkTrace("History", trace);
        }).pipe(f.withClock);
      }),
    );
  });
});
