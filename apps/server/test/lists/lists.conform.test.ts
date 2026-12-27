import { describe, expect, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import type { Observation } from "everystate";
import { databases, firstBatch, fixture, milk, secondBatch } from "./lists-fixture.ts";
import { checkTrace } from "./lists-spec.ts";

describe.each(databases)("Shared list conformance on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("matches the two phones, the late edit and the replayed add", () =>
      Effect.gen(function* () {
        const { store, publications } = yield* fixture;
        yield* store.create("list", "Groceries");
        const start = yield* publications;
        const trace: Observation[] = [{ state: { publications: 0, list: true } }];
        const versions: string[] = [];

        const observe = Effect.fnUntraced(function* (
          action: string,
          params: ReadonlyArray<string | number | boolean>,
          outcome: string,
        ) {
          const detail = yield* store.get("list");
          const current = detail.items.find(({ id }) => id === milk.id);

          if (current !== undefined && !versions.includes(current.version))
            versions.push(current.version);

          trace.push({
            action,
            params: [...params],
            state: {
              outcome,
              publications: (yield* publications) - start,
              ...(current && {
                item: {
                  live: true,
                  used: true,
                  text: current.text,
                  checked: current.checked,
                  version: versions.indexOf(current.version) + 1,
                },
              }),
            },
          });
        });

        yield* store.addItem("list", milk);
        yield* observe("Add", ["milk"], "ok");
        const [first] = (yield* store.get("list")).items;

        if (!first) return yield* Effect.die(new Error("Missing first item"));
        yield* observe("Read", [1], "ok");
        const [second] = (yield* store.get("list")).items;

        if (!second) return yield* Effect.die(new Error("Missing second item"));
        yield* observe("Read", [2], "ok");
        yield* store.updateItem("list", first.id, first.text, true, first.version);
        yield* observe("Check", [1, "milk", true], "ok");

        const edit = yield* store
          .updateItem("list", second.id, "tea", false, second.version)
          .pipe(Effect.result);

        expect(Result.isFailure(edit)).toBe(true);
        yield* observe("Check", [2, "tea", false], Result.isSuccess(edit) ? "ok" : "conflict");
        yield* store.addItem("list", milk);
        yield* observe("Add", ["milk"], "ok");
        yield* Effect.promise(() => checkTrace("Items", trace, 6, { outcome: "ok" }));
      }),
    );

    it.effect("matches the committed order and a late batch receipt", () =>
      Effect.gen(function* () {
        const { store } = yield* fixture;
        yield* store.create("list", "Groceries");
        const trace: Observation[] = [{ state: { rows: [] } }];

        const observe = Effect.fnUntraced(function* (
          action: string,
          params: ReadonlyArray<number | boolean>,
          returned?: { added: readonly string[]; skipped: readonly string[] },
        ) {
          const list = yield* store.get("list");

          trace.push({
            action,
            ...(params.length > 0 && { params: [...params] }),
            state: {
              rows: list.items.map(({ id, text }) => ({ id, text })),
              ...(returned && {
                returned: { added: [...returned.added], skipped: [...returned.skipped] },
              }),
            },
          });
        });

        yield* observe("Send", [1], yield* store.addItems("list", firstBatch));
        yield* observe("Send", [2], yield* store.addItems("list", secondBatch));
        const list = yield* store.get("list");

        for (const item of list.items) {
          yield* store.removeItem("list", item.id, item.version);
          yield* observe("RemoveFirst", []);
        }

        const replay = yield* store.addItems("list", firstBatch);
        expect(replay.added).toEqual(firstBatch.items.map(({ id }) => id));
        expect((yield* store.get("list")).items).toEqual([]);
        yield* observe("Replay", [1, false], replay);
        yield* Effect.promise(() =>
          checkTrace("Batches", trace, 7, { returned: { added: [], skipped: [] } }),
        );
      }),
    );
  });
});
