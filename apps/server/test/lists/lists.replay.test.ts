import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { assert, describe, layer } from "@effect/vitest";
import { Effect } from "effect";
import { listAislesTable, listItemAssignmentsTable } from "../../src/migrations/list-aisles.ts";
import { listBatchesTable, listItemsTable } from "../../src/migrations/lists.ts";
import { overlap } from "../allowances/allowances-fixture.ts";
import { databases, firstBatch, fixture, milk, secondBatch } from "./lists-fixture.ts";

describe.each(databases)("Shared list replays on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("admits one phone check and rejects a stale full item edit", () =>
      Effect.gen(function* () {
        const { store, sql, publications } = yield* fixture;
        yield* store.create("list", "Groceries");
        const item = yield* store.addItem("list", milk);
        const check = store.updateItem("list", item.id, item.text, true, item.version);
        const [checked, second] = yield* overlap(sql, check, check.pipe(Effect.flip));
        assert.deepInclude(second, new Conflict({ id: item.id }));
        assert.deepInclude(
          yield* store
            .updateItem("list", item.id, "oat milk", false, item.version)
            .pipe(Effect.flip),
          new Conflict({ id: item.id }),
        );
        assert.deepEqual((yield* store.get("list")).items, [checked]);
        assert.deepEqual(yield* store.addItem("list", milk), checked);
        assert.deepEqual(
          yield* store.updateItem("list", item.id, item.text, true, checked.version),
          checked,
        );
        assert.equal(yield* publications, 3);

        yield* store.removeItem("list", item.id, checked.version);
        assert.deepInclude(
          yield* store.addItem("list", milk).pipe(Effect.flip),
          new Conflict({ id: item.id }),
        );
        assert.deepInclude(yield* check.pipe(Effect.flip), new NotFound({ id: item.id }));
        assert.deepEqual((yield* store.get("list")).items, []);
        assert.equal(yield* publications, 4);
      }),
    );

    it.effect("serializes list deletion against regular and reviewed adds in both orders", () =>
      Effect.gen(function* () {
        const { store, sql, publications } = yield* fixture;
        const first = yield* store.create("first", "Groceries");
        const second = yield* store.create("second", "Groceries");
        const reviewed = store.addReviewedItems(second.id, () => Effect.succeed([milk]));

        const [added, rejectedDelete] = yield* overlap(
          sql,
          store.addItem(first.id, milk),
          store.remove(first.id, first.version).pipe(Effect.flip),
        );

        assert.equal(rejectedDelete._tag, "Conflict");
        assert.deepEqual((yield* store.get(first.id)).items, [added]);

        const [, rejectedAdd] = yield* overlap(
          sql,
          store.remove(second.id, second.version),
          reviewed.pipe(Effect.flip),
        );

        assert.deepInclude(rejectedAdd, new NotFound({ id: second.id }));

        const third = yield* store.create("third", "Review");

        const [, rejectedReviewedDelete] = yield* overlap(
          sql,
          store.addReviewedItems(third.id, (review) => {
            assert.deepEqual(review.items, []);

            return Effect.succeed([milk, { id: "b", text: "tea" }]);
          }),
          store.remove(third.id, third.version).pipe(Effect.flip),
        );

        assert.equal(rejectedReviewedDelete._tag, "Conflict");
        assert.deepEqual(
          (yield* store.get(third.id)).items.map(({ id }) => id),
          ["a", "b"],
        );
        assert.equal(yield* publications, 6);
      }),
    );

    it.effect(
      "deduplicates overlapping batches, rolls back a late collision, and replays after removal",
      () =>
        Effect.gen(function* () {
          const { store, sql, publications } = yield* fixture;
          yield* store.create("list", "Groceries");

          const [first, second] = yield* overlap(
            sql,
            store.addItems("list", firstBatch),
            store.addItems("list", secondBatch),
          );

          assert.deepEqual(first, { added: ["a", "b"], skipped: [] });
          assert.deepEqual(second, { added: ["d"], skipped: ["c"] });
          const single = yield* store.addItem("list", { id: "single", text: "juice" });
          const batched = yield* store.get("list");
          assert.deepEqual(
            batched.items.map(({ id }) => id),
            ["a", "b", "d", single.id],
          );

          const collision = { requestId: "collision", items: [{ id: "e", text: "bread" }, milk] };
          assert.deepInclude(
            yield* store.addItems("list", collision).pipe(Effect.flip),
            new Conflict({ id: "a" }),
          );
          assert.deepEqual(yield* store.get("list"), batched);

          for (const item of batched.items) {
            const edited = yield* store.updateItem("list", item.id, "changed", true, item.version);
            yield* store.removeItem("list", item.id, edited.version);
          }

          assert.deepEqual(yield* store.addItems("list", firstBatch), first);
          assert.deepEqual(yield* store.addItems("list", secondBatch), second);
          assert.deepInclude(
            yield* store
              .addItems("list", { ...firstBatch, items: [...firstBatch.items].reverse() })
              .pipe(Effect.flip),
            new Conflict({ id: "first" }),
          );
          assert.deepEqual((yield* store.get("list")).items, []);
          assert.equal(yield* publications, 12);

          const again = yield* store.addItem("list", { id: "new", text: "toast" });
          assert.deepEqual(
            yield* store.addItems("list", {
              requestId: "skip",
              items: [{ ...again, id: "available" }],
              skipActiveDuplicates: true,
            }),
            { added: [], skipped: ["available"] },
          );
          yield* store.addItem("list", { id: "available", text: "bread" });
          assert.equal(yield* publications, 14);
        }),
    );

    it.effect("serializes an aisle removal and a placement, preserving independent revisions", () =>
      Effect.gen(function* () {
        const { store, sql } = yield* fixture;
        const list = yield* store.create("list", "Groceries");
        const item = yield* store.addItem(list.id, milk);
        const aisle = yield* store.createAisle(list.id, "produce", "Produce");
        const second = yield* store.createAisle(list.id, "pantry", "Pantry");
        const initial = yield* store.getGrouped(list.id);

        const [placement, stalePlacement] = yield* overlap(
          sql,
          store.assignItemAisle(list.id, item.id, {
            aisleId: aisle.id,
            assignmentVersion: "initial",
          }),
          store
            .assignItemAisle(list.id, item.id, { aisleId: second.id, assignmentVersion: "initial" })
            .pipe(Effect.flip),
        );

        assert.equal(stalePlacement._tag, "Conflict");
        const checked = yield* store.updateItem(list.id, item.id, item.text, true, item.version);
        const renamed = yield* store.update(list.id, "Market", list.version);
        assert.equal((yield* store.getGrouped(list.id)).aislesVersion, initial.aislesVersion);

        const [, late] = yield* overlap(
          sql,
          store.removeAisle(list.id, aisle.id, aisle.version),
          store
            .assignItemAisle(list.id, item.id, {
              aisleId: second.id,
              assignmentVersion: placement.assignmentVersion,
            })
            .pipe(Effect.flip),
        );

        assert.equal(late._tag, "Conflict");
        const grouped = yield* store.getGrouped(list.id);
        assert.deepEqual(
          grouped.aisles.map(({ id, items }) => [id, items]),
          [[second.id, []]],
        );
        assert.lengthOf(grouped.unassigned, 1);
        const [unassigned] = grouped.unassigned;
        assert.deepInclude(unassigned, { ...checked, aisleId: null });
        assert.notEqual(unassigned?.assignmentVersion, placement.assignmentVersion);
        assert.deepEqual(yield* store.get(list.id), { ...renamed, items: [checked] });
        assert.equal(
          (yield* store.createAisle(list.id, aisle.id, aisle.name).pipe(Effect.flip))._tag,
          "Conflict",
        );
        assert.equal(
          (yield* store.updateAisle(list.id, aisle.id, "Fruit", aisle.version).pipe(Effect.flip))
            ._tag,
          "NotFound",
        );

        yield* store.removeItem(list.id, item.id, checked.version);
        assert.equal(
          (yield* store.remove(list.id, renamed.version).pipe(Effect.flip))._tag,
          "Conflict",
        );
        assert.equal(
          (yield* store.remove(list.id, renamed.version, initial.aislesVersion).pipe(Effect.flip))
            ._tag,
          "Conflict",
        );
        yield* store.remove(list.id, renamed.version, grouped.aislesVersion);

        for (const table of [
          listItemAssignmentsTable,
          listItemsTable,
          listAislesTable,
          listBatchesTable,
        ]) {
          assert.deepEqual(yield* sql`SELECT 1 FROM ${sql(table)} WHERE list_id = ${list.id}`, []);
        }

        assert.equal((yield* store.create(list.id, list.name).pipe(Effect.flip))._tag, "Conflict");
        assert.equal((yield* store.getGrouped(list.id).pipe(Effect.flip))._tag, "NotFound");
      }),
    );

    it.effect("replays same-ID creates and rejects reorder against a concurrent append", () =>
      Effect.gen(function* () {
        const { store, sql, publications } = yield* fixture;
        const create = store.create("list", "Groceries");
        const [list, replay] = yield* overlap(sql, create, create);
        assert.deepEqual(replay, list);
        const renamed = yield* store.update(list.id, "Market", list.version);
        assert.deepEqual(yield* create, renamed);
        assert.equal(
          (yield* store.create(list.id, renamed.name).pipe(Effect.flip))._tag,
          "Conflict",
        );
        assert.equal(
          (yield* store.update(list.id, "Other", list.version).pipe(Effect.flip))._tag,
          "Conflict",
        );

        const createAisle = store.createAisle(list.id, "a", "Produce");
        const [a, sameAisle] = yield* overlap(sql, createAisle, createAisle);
        assert.deepEqual(sameAisle, a);
        const b = yield* store.createAisle(list.id, "b", "Pantry");
        const catalog = yield* store.getGrouped(list.id);

        const duplicate = store.reorderAisles(list.id, ["b", "b"], catalog.aislesVersion);
        assert.instanceOf(yield* duplicate.pipe(Effect.flip), Conflict);
        assert.deepEqual(yield* store.getGrouped(list.id), catalog);

        const [, conflict] = yield* overlap(
          sql,
          store.createAisle(list.id, "c", "Frozen"),
          store.reorderAisles(list.id, ["b", "a"], catalog.aislesVersion).pipe(Effect.flip),
        );

        assert.equal(conflict._tag, "Conflict");
        yield* store.removeAisle(list.id, b.id, b.version);
        const next = yield* store.getGrouped(list.id);
        assert.deepEqual(
          next.aisles.map(({ id }) => id),
          ["a", "c"],
        );
        yield* store.reorderAisles(list.id, ["c", "a"], next.aislesVersion);
        const renameAisle = yield* store.updateAisle(list.id, a.id, "Fruit", a.version);
        assert.deepEqual(yield* createAisle, renameAisle);
        assert.equal(
          (yield* store.updateAisle(list.id, a.id, "Greens", a.version).pipe(Effect.flip))._tag,
          "Conflict",
        );
        yield* store.createAisle(list.id, "d", "Bakery");
        assert.deepEqual(
          (yield* store.getGrouped(list.id)).aisles.map(({ id }) => id),
          ["c", "a", "d"],
        );
        assert.equal(yield* publications, 9);
      }),
    );

    it.effect(
      "copies a detached snapshot and serializes both orders of template deletion and copy",
      () =>
        Effect.gen(function* () {
          const { store, sql, publications } = yield* fixture;
          const source = yield* store.create("source", "Groceries");
          const first = yield* store.addItem(source.id, milk);
          const second = yield* store.addItem(source.id, { ...milk, id: "b" });

          const checked = yield* store.updateItem(
            source.id,
            first.id,
            "oat milk",
            true,
            first.version,
          );

          const template = yield* store.createTemplate("template", source.id, "Weekly");
          assert.deepEqual(template.items, ["oat milk", "milk"]);

          const edited = yield* store.updateItem(
            source.id,
            checked.id,
            "coffee",
            false,
            checked.version,
          );

          yield* store.removeItem(source.id, edited.id, edited.version);

          const copy = store.instantiateTemplate(template.id, "copy", "Saturday");

          const [copied] = yield* overlap(
            sql,
            copy,
            store.removeTemplate(template.id, template.version),
          );

          assert.deepEqual(yield* copy, copied);
          const copiedItems = (yield* store.get(copied.id)).items;
          assert.deepEqual(
            copiedItems.map(({ text, checked }) => ({ text, checked })),
            [
              { text: "oat milk", checked: false },
              { text: "milk", checked: false },
            ],
          );
          assert.isTrue(copiedItems.every(({ id }) => id !== first.id && id !== second.id));
          assert.equal(
            (yield* store.createTemplate(template.id, source.id, template.name).pipe(Effect.flip))
              ._tag,
            "Conflict",
          );
          const other = yield* store.createTemplate("other", source.id, "Next week");
          const lateCopy = store.instantiateTemplate(other.id, "late", "Sunday");

          const [, missing] = yield* overlap(
            sql,
            store.removeTemplate(other.id, other.version),
            lateCopy.pipe(Effect.flip),
          );

          assert.deepInclude(missing, new NotFound({ id: other.id }));
          assert.equal((yield* store.get("late").pipe(Effect.flip))._tag, "NotFound");
          assert.equal((yield* store.create("late", "Available")).id, "late");
          assert.equal(yield* publications, 12);
        }),
    );

    it.effect(
      "replays an empty source snapshot after deleting its source and rolls back a losing save",
      () =>
        Effect.gen(function* () {
          const { store, sql } = yield* fixture;
          const list = yield* store.create("list", "Empty");
          const save = store.createTemplate("saved", list.id, "Empty template");
          const [saved] = yield* overlap(sql, save, store.remove(list.id, list.version));
          assert.deepEqual(saved.items, []);
          assert.deepEqual(yield* save, saved);

          const other = yield* store.create("other", "Other");

          const [, missing] = yield* overlap(
            sql,
            store.remove(other.id, other.version),
            store.createTemplate("late", other.id, "Late").pipe(Effect.flip),
          );

          assert.deepInclude(missing, new NotFound({ id: other.id }));
          assert.equal((yield* store.getTemplate("late").pipe(Effect.flip))._tag, "NotFound");
          assert.equal(
            (yield* store.createTemplate("late", list.id, "Late").pipe(Effect.flip))._tag,
            "NotFound",
          );
        }),
    );
  });
});
