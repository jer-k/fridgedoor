import { describe, expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { conform, init } from "everystate";
import {
  completionDatabases,
  completionFixture,
  localTime,
  setTime,
} from "./task-completions-fixture.ts";
import { completionSpec } from "./task-completions-spec.ts";
import { completionTrace, type CompletionTraceEntry } from "./task-completions-trace.ts";
import { TaskStore } from "../../src/tasks/store.ts";

const checkTrace = (config: "Mixed" | "Cycles", trace: ReturnType<typeof completionTrace>) =>
  Effect.gen(function* () {
    expect(trace.flatMap(({ state }) => state?.["outcome"] ?? [])).toEqual(
      config === "Mixed"
        ? ["ok", "conflict", "ok", "ok", "conflict", "conflict"]
        : ["ok", "ok", "ok", "conflict", "ok"],
    );

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const result = conform({ ...completionSpec(config), trace });
    expect(result.status, JSON.stringify({ trace, result }, null, 2)).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const corrupted = structuredClone(trace);
    const delivered = corrupted.find((observation) => observation.action === "Deliver");

    if (delivered?.state === undefined) throw new Error("Missing a recorded delivery");

    delivered.state["changes"] = -1;
    const wrong = conform({ ...completionSpec(config), trace: corrupted });
    expect(wrong.status).toBe("mismatch");
    expect(wrong.line).toBe(corrupted.indexOf(delivered) + 1);
  });

describe.each(completionDatabases)("Task completion traces on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("conforms through a routine completion, retry, star and legacy undo", () =>
      Effect.gen(function* () {
        yield* setTime(localTime(0));
        const fixture = yield* completionFixture("personal");
        const tasks = yield* TaskStore;
        const target = fixture.target();
        const operations = [SecureRandom.uuidV4Unsafe(), SecureRandom.uuidV4Unsafe()] as const;
        const entries: CompletionTraceEntry[] = [{ snapshot: yield* fixture.snapshot }];

        const guard = yield* fixture.observe(target, operations[0]);
        entries.push({
          step: { action: "Observe", params: [1, 1, 1, 1, "done"] },
          snapshot: yield* fixture.snapshot,
        });
        const competing = yield* fixture.observe(target, operations[1]);
        entries.push({
          step: { action: "Observe", params: [2, 1, 1, 1, "skipped"] },
          snapshot: yield* fixture.snapshot,
        });

        const done = fixture.write(target, "done", guard, fixture.ada.id);

        const deliver = Effect.fnUntraced(function* (amended: boolean) {
          const response = yield* (
            amended ? fixture.write(target, "skipped", guard, fixture.ada.id) : done
          ).pipe(Effect.result);

          entries.push({
            step: { action: "Deliver", params: [1, amended] },
            snapshot: yield* fixture.snapshot,
            response,
          });
        });

        yield* deliver(false);
        const [credit] = yield* tasks.listRecognition({ taskId: target.taskId });

        if (credit === undefined) return yield* Effect.die("Expected credit for the done task");

        yield* tasks.setRecognition({ ...credit, starred: true });
        entries.push({
          step: { action: "Star", params: [1, 1] },
          snapshot: yield* fixture.snapshot,
        });
        yield* deliver(true);
        yield* deliver(false);

        const response = yield* fixture.write(target, "pending").pipe(Effect.result);
        entries.push({
          step: { action: "Legacy", params: [1, 1, 1, "pending", "ordinary"] },
          snapshot: yield* fixture.snapshot,
          response,
        });
        yield* deliver(false);
        entries.push({
          step: { action: "Deliver", params: [2, false] },
          response: yield* fixture.write(target, "skipped", competing).pipe(Effect.result),
          snapshot: yield* fixture.snapshot,
        });

        yield* checkTrace("Mixed", completionTrace(entries, "personal", operations));
      }),
    );

    it.effect("conforms through a late cycle finish and rejected undo with later activity", () =>
      Effect.gen(function* () {
        yield* setTime(localTime(0));
        const fixture = yield* completionFixture("cycle");
        const ada = fixture.target();
        const sam = fixture.target(1, fixture.sam.id);
        const operations = [SecureRandom.uuidV4Unsafe(), SecureRandom.uuidV4Unsafe()] as const;
        const entries: CompletionTraceEntry[] = [{ snapshot: yield* fixture.snapshot }];

        entries.push({
          step: { action: "Legacy", params: [1, 1, 1, "done", "ordinary"] },
          response: yield* fixture.write(ada, "done").pipe(Effect.result),
          snapshot: yield* fixture.snapshot,
        });
        const guard = yield* fixture.observe(sam, operations[0]);
        entries.push({
          step: { action: "Observe", params: [1, 1, 2, 2, "skipped"] },
          snapshot: yield* fixture.snapshot,
        });

        for (const day of [1, 2]) {
          yield* setTime(localTime(day));
          entries.push({ step: { action: "AdvanceDay" }, snapshot: yield* fixture.snapshot });
        }

        const finish = fixture.write(sam, "skipped", guard);
        entries.push({
          step: { action: "Deliver", params: [1, false] },
          response: yield* finish.pipe(Effect.result),
          snapshot: yield* fixture.snapshot,
        });
        const undo = yield* fixture.observe(sam, operations[1]);
        entries.push({
          step: { action: "Observe", params: [2, 1, 2, 2, "pending"] },
          snapshot: yield* fixture.snapshot,
        });
        entries.push({
          step: { action: "Legacy", params: [3, 1, 1, "done", "ordinary"] },
          response: yield* fixture.write(fixture.target(3), "done").pipe(Effect.result),
          snapshot: yield* fixture.snapshot,
        });
        entries.push({
          step: { action: "Deliver", params: [2, false] },
          response: yield* fixture.write(sam, "pending", undo).pipe(Effect.result),
          snapshot: yield* fixture.snapshot,
        });
        entries.push({
          step: { action: "Deliver", params: [1, false] },
          response: yield* finish.pipe(Effect.result),
          snapshot: yield* fixture.snapshot,
        });

        yield* checkTrace("Cycles", completionTrace(entries, "cycle", operations));
      }),
    );
  });
});
