import { assert, describe, layer } from "@effect/vitest";
import type { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Exit, Layer, Predicate, Result } from "effect";
import { WeekGroceriesService } from "../../src/dinners/groceries-service.ts";
import { weekGroceriesReceiptsTable } from "../../src/dinners/groceries-migration.ts";
import { ListStore } from "../../src/lists/store.ts";
import { mealsTable } from "../../src/migrations/index.ts";
import { overlap } from "../allowances/allowances-fixture.ts";
import {
  databases,
  fixture,
  listId,
  mealDinner,
  mealId,
  recipe,
  start,
  textDinner,
  weekFixture,
} from "./meals-fixture.ts";

const peerDate = "2033-01-02";

describe.each(databases)("Meals replays on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("serializes two first writes and two recipe edits with the same revision", () =>
      Effect.gen(function* () {
        const { sql, dinners, publications } = yield* fixture;
        const write = { version: null, dinner: textDinner("Leftovers") };

        const [winner, loser] = yield* overlap(
          sql,
          dinners.setDinner(start, write),
          Effect.result(dinners.setDinner(start, { ...write, dinner: textDinner("Toast") })),
        );

        assert(Result.isFailure(loser));
        assert.equal(loser.failure._tag, "Conflict");
        assert.deepEqual(yield* dinners.getDinner(start), winner);
        assert.deepEqual(yield* dinners.setDinner(start, write), winner);

        const meal = yield* dinners.createMeal(mealId, recipe);
        const edit = { ...recipe, instructions: ["Simmer"] };

        const [saved, rejected] = yield* overlap(
          sql,
          dinners.writeMeal(mealId, edit, meal.version),
          Effect.result(
            dinners.writeMeal(mealId, { ...edit, instructions: ["Bake"] }, meal.version),
          ),
        );

        assert(Result.isFailure(rejected));
        assert.equal(rejected.failure._tag, "Conflict");
        assert.deepEqual(yield* dinners.writeMeal(mealId, edit, meal.version), saved);
        assert.deepEqual(yield* dinners.writeMeal(mealId, recipe, saved.version), saved);
        assert.equal(yield* publications, 3);
      }),
    );

    it.effect("reports a missing meal when a maintenance delete wins the race", () =>
      Effect.gen(function* () {
        const { sql, dinners, publications } = yield* fixture;
        yield* dinners.createMeal(mealId, recipe);
        const remove = sql`DELETE FROM ${sql(mealsTable)} WHERE id = ${mealId}`;

        const [, link] = yield* overlap(
          sql,
          remove,
          Effect.result(dinners.setDinner(start, { version: null, dinner: mealDinner })),
        );

        assert(Result.isFailure(link));
        assert.equal(link.failure._tag, "NotFound");
        assert.equal(link.failure.id, mealId);
        assert.equal((yield* dinners.getDinner(start)).dinner, null);
        assert.equal(yield* publications, 1);
      }),
    );

    it.effect("keeps the meal when a dinner reference wins the race", () =>
      Effect.gen(function* () {
        const { sql, dinners, publications } = yield* fixture;
        yield* dinners.createMeal(mealId, recipe);

        const [saved, remove] = yield* overlap(
          sql,
          dinners.setDinner(start, { version: null, dinner: mealDinner }),
          Effect.exit(sql`DELETE FROM ${sql(mealsTable)} WHERE id = ${mealId}`),
        );

        assert(Exit.isFailure(remove));
        assert.deepEqual(yield* dinners.getDinner(start), saved);
        assert.equal((yield* dinners.getMeal(mealId)).id, mealId);
        assert.equal(yield* publications, 2);
      }),
    );

    const mutations = {
      dinner: (f) =>
        f.dinners
          .setDinner(peerDate, { version: null, dinner: textDinner("Toast") })
          .pipe(Effect.asVoid),
      reference: (f) =>
        f.dinners.setDinner(peerDate, { version: null, dinner: mealDinner }).pipe(Effect.asVoid),
      meal: (f) =>
        f.dinners
          .writeMeal(mealId, { ...recipe, instructions: ["Simmer"] }, f.meal.version)
          .pipe(Effect.asVoid),
      list: (f) => f.lists.update(listId, "Market", f.list.version).pipe(Effect.asVoid),
      batch: (f) =>
        f.lists
          .addItems(listId, { requestId: "peer", items: [{ id: "pear", text: "Pear" }] })
          .pipe(Effect.asVoid),
    } satisfies Record<
      string,
      (f: Effect.Success<typeof weekFixture>) => Effect.Effect<void, Conflict | NotFound>
    >;

    for (const [name, edit] of Object.entries(mutations)) {
      it.effect(`checks the review when the ${name} edit wins`, () =>
        Effect.gen(function* () {
          const f = yield* weekFixture;

          const [, commit] = yield* overlap(
            f.sql,
            edit(f),
            Effect.result(f.groceries.commit(f.payload)),
          );

          assert(Result.isFailure(commit));
          assert.equal(commit.failure._tag, "WeekGroceriesChanged");
          assert.deepEqual(
            (yield* f.lists.get(listId)).items.map(({ text }) => text),
            name === "batch" ? ["Pear"] : [],
          );
          assert.equal(yield* f.publications, 4);
        }),
      );

      it.effect(`keeps the result when the commit wins before the ${name} edit`, () =>
        Effect.gen(function* () {
          const f = yield* weekFixture;

          const [receipt] = yield* overlap(f.sql, f.groceries.commit(f.payload), edit(f));

          assert.deepEqual(yield* f.groceries.commit(f.payload), receipt);
          assert.deepEqual(
            (yield* f.lists.get(listId)).items.map(({ text }) => text),
            name === "batch" ? ["Salt", "2 eggs", "2 eggs", "Pear"] : ["Salt", "2 eggs", "2 eggs"],
          );
          assert.equal(yield* f.publications, 5);
        }),
      );
    }

    it.effect("publishes and inserts once for two copies of the same request", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;
        const commit = f.groceries.commit(f.payload);
        const [receipt, duplicate] = yield* overlap(f.sql, commit, commit);
        assert.deepEqual(duplicate, receipt);
        assert.deepEqual(
          receipt.added.map(({ ingredientId }) => ingredientId),
          f.payload.selectedIds,
        );
        const { items } = yield* f.lists.get(listId);
        assert.deepEqual(
          items.map(({ id, text, checked }) => [id, text, checked]),
          receipt.added.map(({ itemId }, index) => [
            itemId,
            ["Salt", "2 eggs", "2 eggs"][index],
            false,
          ]),
        );
        assert.equal(new Set(items.map(({ id }) => id)).size, 3);
        assert.equal(yield* f.publications, 4);

        for (const changed of [
          { selectedIds: f.payload.selectedIds.toReversed() },
          { pantryExcludedIds: [] },
          { reviewVersion: "a".repeat(64) },
          { start: peerDate },
          { listId: "other" },
        ]) {
          const result = yield* Effect.result(f.groceries.commit({ ...f.payload, ...changed }));

          assert(Result.isFailure(result));
          assert(Predicate.isTagged(result.failure, "Conflict"));
          assert.equal(result.failure.id, f.payload.requestId);
        }

        assert.equal(yield* f.publications, 4);
      }),
    );

    it.effect("releases a rejected claim and accepts the corrected body for the same ID", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;
        const table = f.sql(weekGroceriesReceiptsTable);

        for (const id of [f.id(99), f.id(4)]) {
          const result = yield* Effect.result(
            f.groceries.commit({
              ...f.payload,
              selectedIds: [f.id(3), id],
            }),
          );

          assert(Result.isFailure(result));
          assert.equal(result.failure._tag, "InvalidWeekGroceries");
          assert.deepEqual(yield* f.sql`SELECT request_id FROM ${table}`, []);
          assert.deepEqual((yield* f.lists.get(listId)).items, []);
          assert.equal(yield* f.publications, 3);
        }

        const receipt = yield* f.groceries.commit(f.payload);
        assert.lengthOf(receipt.added, 3);
        assert.equal(yield* f.publications, 4);
      }),
    );

    it.effect("revalidates different weekly request IDs after waiting for the destination", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;
        const another = { ...f.payload, requestId: "another-review" };

        const [receipt, stale] = yield* overlap(
          f.sql,
          f.groceries.commit(f.payload),
          Effect.result(f.groceries.commit(another)),
        );

        assert(Result.isFailure(stale));
        assert.equal(stale.failure._tag, "WeekGroceriesChanged");
        assert.equal(yield* f.publications, 4);
        assert.deepEqual(
          (yield* f.lists.get(listId)).items.map(({ id }) => id),
          receipt.added.map(({ itemId }) => itemId),
        );

        const current = yield* f.groceries.review(another);

        const accepted = yield* f.groceries.commit({
          ...another,
          reviewVersion: current.reviewVersion,
        });

        assert.lengthOf(accepted.added, receipt.added.length);
        assert.equal(yield* f.publications, 5);
      }),
    );

    it.effect("does not send to a deleted list and preserves the receipt when deletion loses", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;
        const other = yield* f.lists.create("other", "Market");
        const review = yield* f.groceries.review({ ...f.payload, listId: other.id });

        const [, missing] = yield* overlap(
          f.sql,
          f.lists.remove(other.id, other.version),
          Effect.result(
            f.groceries.commit({
              ...f.payload,
              listId: other.id,
              reviewVersion: review.reviewVersion,
            }),
          ),
        );

        assert(Result.isFailure(missing));
        assert.equal(missing.failure._tag, "NotFound");

        const [receipt, blockedDelete] = yield* overlap(
          f.sql,
          f.groceries.commit(f.payload),
          Effect.result(f.lists.remove(listId, f.list.version)),
        );

        assert(Result.isFailure(blockedDelete));
        assert.equal(blockedDelete.failure._tag, "Conflict");

        for (const item of (yield* f.lists.get(listId)).items) {
          yield* f.lists.removeItem(listId, item.id, item.version);
        }

        yield* f.lists.remove(listId, f.list.version);
        const changes = yield* f.publications;
        assert.deepEqual(yield* f.groceries.commit(f.payload), receipt);
        assert.equal(yield* f.publications, changes);
      }),
    );

    it.effect("revalidates a review assembled across a list write and a dinner write", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;

        const snapshot = yield* Effect.flatMap(WeekGroceriesService, (service) =>
          service.review(f.payload),
        ).pipe(
          Effect.provide(
            WeekGroceriesService.layer.pipe(
              Layer.fresh,
              Layer.provide(
                Layer.succeed(ListStore, {
                  ...f.lists,
                  get: (id) =>
                    f.lists.get(id).pipe(
                      Effect.tap(() =>
                        f.lists.addItem(id, { id: "temporary", text: "Salt" }).pipe(Effect.orDie),
                      ),
                      Effect.tap(() =>
                        f.dinners
                          .setDinner(peerDate, {
                            version: null,
                            dinner: textDinner("Toast"),
                          })
                          .pipe(Effect.orDie),
                      ),
                    ),
                }),
              ),
            ),
          ),
        );

        assert.equal(snapshot.days.at(-1)?.dinner?.kind, "text");
        assert.equal(snapshot.ingredients.find(({ text }) => text === "Salt")?.activeMatchCount, 0);

        const payload = { ...f.payload, reviewVersion: snapshot.reviewVersion };
        const stale = yield* Effect.result(f.groceries.commit(payload));
        assert(Result.isFailure(stale));
        assert.equal(stale.failure._tag, "WeekGroceriesChanged");
        const temporary = (yield* f.lists.get(listId)).items[0];
        assert.isDefined(temporary);
        yield* f.lists.removeItem(listId, temporary.id, temporary.version);
        assert.equal((yield* f.groceries.review(f.payload)).reviewVersion, snapshot.reviewVersion);
        assert.lengthOf((yield* f.groceries.commit(payload)).added, 3);
      }),
    );

    it.effect("uses every day and supports the last representable seven-date review", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;

        const dates = [
          "2032-12-27",
          "2032-12-28",
          "2032-12-29",
          "2032-12-30",
          "2032-12-31",
          "2033-01-01",
          "2033-01-02",
        ];

        assert.deepEqual(
          f.review.days.map(({ date }) => date),
          dates,
        );
        const read = f.groceries.review({ ...f.payload, pantryExcludedIds: [] });

        for (const date of dates) {
          const revision = (yield* read).reviewVersion;
          const day = yield* f.dinners.getDinner(date);

          const set = yield* f.dinners.setDinner(date, {
            version: day.version,
            dinner: textDinner("Toast"),
          });

          const saved = (yield* read).reviewVersion;
          assert.notEqual(saved, revision);
          yield* f.dinners.setDinner(date, { version: set.version, dinner: null });
          assert.notEqual((yield* read).reviewVersion, saved);
        }

        const last = yield* f.groceries.review({
          listId,
          start: "9999-12-25",
          pantryExcludedIds: [],
        });

        assert.equal(last.days.at(-1)?.date, "9999-12-31");

        const pastEnd = yield* Effect.result(
          f.groceries.review({ listId, start: "9999-12-26", pantryExcludedIds: [] }),
        );

        assert(Result.isFailure(pastEnd));
        assert.equal(pastEnd.failure._tag, "InvalidWeekGroceries");
      }),
    );

    it.effect("seals pantry choices and flat revisions but ignores aisle placement", () =>
      Effect.gen(function* () {
        const f = yield* weekFixture;
        const item = yield* f.lists.addItem(listId, { id: "salt", text: "Salt" });
        yield* f.lists.addItem(listId, { id: "milk", text: "Milk" });
        const read = f.groceries.review(f.payload);
        const original = yield* read;
        const aisle = yield* f.lists.createAisle(listId, "spices", "Spices");
        yield* f.lists.assignItemAisle(listId, item.id, {
          aisleId: aisle.id,
          assignmentVersion: "initial",
        });
        assert.equal((yield* read).reviewVersion, original.reviewVersion);

        const checked = yield* f.lists.updateItem(listId, item.id, item.text, true, item.version);
        const afterCheck = yield* read;
        assert.notEqual(afterCheck.reviewVersion, original.reviewVersion);
        assert.equal(
          afterCheck.ingredients.find(({ text }) => text === item.text)?.activeMatchCount,
          0,
        );
        assert.deepEqual(
          (yield* f.lists.get(listId)).items.map(({ id }) => id),
          ["milk", "salt"],
        );
        yield* f.lists.updateItem(listId, item.id, item.text, false, checked.version);
        const beforeRename = yield* read;
        assert.notEqual(beforeRename.reviewVersion, original.reviewVersion);
        const renamed = yield* f.lists.update(listId, "Market", f.list.version);
        yield* f.lists.update(listId, f.list.name, renamed.version);
        const current = yield* read;
        assert.notEqual(current.reviewVersion, beforeRename.reviewVersion);

        const changed = yield* Effect.result(
          f.groceries.commit({
            ...f.payload,
            reviewVersion: current.reviewVersion,
            pantryExcludedIds: [],
          }),
        );

        assert(Result.isFailure(changed));
        assert.equal(changed.failure._tag, "WeekGroceriesChanged");
        assert.lengthOf((yield* f.lists.get(listId)).items, 2);
      }),
    );
  });
});
