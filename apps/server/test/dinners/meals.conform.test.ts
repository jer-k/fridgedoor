import { assert, describe, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import type { Observation } from "everystate";
import { databases, fixture, listId, start, textDinner, weekFixture } from "./meals-fixture.ts";
import { checkTrace } from "./meals-spec.ts";

describe.each(databases)("Meal conformance on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("conforms through two empty reads, a lost result, a retry and a stale dinner", () =>
      Effect.gen(function* () {
        const { dinners, publications } = yield* fixture;
        const trace: Observation[] = [];
        const revisions = new Map<string | null, number>([[null, 0]]);

        const read = Effect.fnUntraced(function* (device: string) {
          const { version } = yield* dinners.getDinner(start);
          const observed = revisions.get(version);
          assert.isDefined(observed);
          trace.push({
            action: "Read",
            params: [device, "dinner"],
            state: { reads: { [device]: { dinner: observed, "...": 0 }, "...": 0 } },
          });

          return version;
        });

        trace.push({ action: null, state: { events: yield* publications } });
        const a = yield* read("a");
        const b = yield* read("b");

        const save = Effect.fnUntraced(function* (
          device: string,
          version: string | null,
          value: number,
        ) {
          const result = yield* Effect.result(
            dinners.setDinner(start, {
              version,
              dinner: textDinner(value === 1 ? "Toast" : "Pizza"),
            }),
          );

          const stored = yield* dinners.getDinner(start);

          if (!revisions.has(stored.version)) revisions.set(stored.version, revisions.size);

          const revision = revisions.get(stored.version);
          const reply = Result.isSuccess(result) ? revisions.get(result.success.version) : -1;
          const text = stored.dinner?.kind === "text" ? stored.dinner.text : null;
          assert.isDefined(revision);
          assert.isDefined(reply);
          trace.push({
            action: "Write",
            params: [device, "dinner", value],
            state: {
              rows: {
                dinner: { v: revision, value: text === "Toast" ? 1 : 2, "...": 0 },
                "...": 0,
              },
              reply,
              events: yield* publications,
            },
          });
        });

        yield* save("a", a, 1);
        yield* save("b", b, 2);
        yield* save("a", a, 1);
        yield* Effect.promise(() => checkTrace("Writes", trace, 5, { reply: 2 }));
      }),
    );

    it.effect("conforms through rejection, a weekly commit and replay after list deletion", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;
        const initialEvents = yield* f.publications;

        const labels = new Map([
          [f.id(1), 1],
          [f.id(2), 2],
          [f.id(4), 3],
        ]);

        const sources = new Map<string, number>();

        const trace: Observation[] = [
          { action: null, state: { events: 0, rows: [] } },
          { action: "Review", params: ["a", 1] },
        ];

        let listRemovalEvents = 0;

        const deliver = Effect.fnUntraced(function* (selection: readonly number[]) {
          const selectedIds = selection.map((label) => {
            const entry = [...labels].find(([, value]) => label === value);
            assert.isDefined(entry);

            return entry[0];
          });

          const result = yield* Effect.result(f.groceries.commit({ ...f.payload, selectedIds }));

          const added = Result.isSuccess(result)
            ? result.success.added.map(({ ingredientId, itemId }) => {
                const label = labels.get(ingredientId);
                assert.isDefined(label);
                sources.set(itemId, label);

                return label;
              })
            : [];

          const list = yield* Effect.result(f.lists.get(listId));
          const events = (yield* f.publications) - initialEvents;
          trace.push({
            action: "Deliver",
            params: ["a", selection, 1],
            state: {
              outcome: added,
              rows: Result.isSuccess(list)
                ? list.success.items.map(({ id }) => sources.get(id) ?? 0)
                : [],
              events: events - listRemovalEvents,
            },
          });
        });

        yield* deliver([3]);
        yield* deliver([2, 1]);
        yield* deliver([1, 2]);
        const beforeRemoval = yield* f.publications;

        for (const item of (yield* f.lists.get(listId)).items) {
          yield* f.lists.removeItem(listId, item.id, item.version);
        }

        yield* f.lists.remove(listId, f.list.version);
        listRemovalEvents = (yield* f.publications) - beforeRemoval;
        trace.push({ action: "RemoveList", state: { rows: [] } });
        yield* deliver([2, 1]);
        yield* Effect.promise(() => checkTrace("Week", trace, 4, { rows: [1, 2] }));
      }),
    );
  });
});
