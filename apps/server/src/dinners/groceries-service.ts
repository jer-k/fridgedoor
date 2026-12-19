import {
  InvalidWeekGroceries,
  WeekGroceriesChanged,
  type WeekGroceriesCommit,
  type WeekGroceriesReview,
  type WeekGroceriesReviewRequest,
} from "@fridgedoor/domain/dinners";
import type { SharedListDetail } from "@fridgedoor/domain/lists";
import { Context, Effect, Layer } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Temporal } from "temporal-polyfill";
import { ListStore } from "../lists/store.ts";
import { WeekGroceriesStore } from "./groceries-store.ts";
import { DinnerStore } from "./store.ts";

type Ingredient = WeekGroceriesReview["ingredients"][number];

type IngredientGroup = Omit<Ingredient, "count" | "sources"> & {
  sources: Ingredient["sources"][number][];
};

const makeWeekGroceriesService = Effect.gen(function* () {
  const dinners = yield* DinnerStore;
  const lists = yield* ListStore;
  const receipts = yield* WeekGroceriesStore;
  const digest = yield* Digest.Digest;

  const fingerprint = (fields: readonly unknown[]) =>
    digest.digestHex(Digest.sha256, new TextEncoder().encode(JSON.stringify(fields)));

  const snapshot = Effect.fn(function* (
    { start, pantryExcludedIds }: WeekGroceriesReviewRequest,
    { items, ...destination }: typeof SharedListDetail.Type,
  ) {
    const first = Temporal.PlainDate.from(start);

    if (first.add({ days: 6 }).year > 9999) {
      return yield* new InvalidWeekGroceries({ reason: "week" });
    }

    const dates = [
      start,
      ...Array.from({ length: 6 }, (_, offset) => first.add({ days: offset + 1 }).toString()),
    ] as const;

    const planned = yield* dinners.readGroceriesWeek(dates);
    const pantry = new Set(pantryExcludedIds);
    const groups = new Map<string, IngredientGroup>();
    const textById = new Map<string, string>();
    const active = new Map<string, number>();

    for (const item of items) {
      if (!item.checked) {
        active.set(item.text, (active.get(item.text) ?? 0) + 1);
      }
    }

    const days = planned.map(({ date, version, dinner }) => {
      if (dinner?.kind !== "meal") return { date, version, dinner };

      const { id: mealId, name, version: mealVersion, ingredients } = dinner.meal;
      ingredients.forEach((text, index) => {
        const line = index + 1;
        const id = `${date}-${mealVersion}-${line}`;
        const source = { id, date, line, pantryExcluded: pantry.has(id) };
        const existing = groups.get(text);
        textById.set(id, text);

        if (existing) {
          existing.sources.push(source);
        } else {
          groups.set(text, {
            text,
            sources: [source],
            activeMatchCount: active.get(text) ?? 0,
          });
        }
      });

      return {
        date,
        version,
        dinner: {
          kind: "meal",
          mealId,
          name,
          version: mealVersion,
          ingredientCount: ingredients.length,
        },
      } as const;
    });

    const reviewVersion = yield* fingerprint([
      2,
      days,
      destination.id,
      destination.version,
      items.map(({ id, version }) => [id, version]),
      pantryExcludedIds.toSorted(),
    ]);

    const review: WeekGroceriesReview = {
      days,
      destination,
      ingredients: [...groups.values()].map((group) => ({
        ...group,
        count: group.sources.length,
      })),
      reviewVersion,
    };

    return { review, textById, pantry };
  });

  const review = Effect.fn(function* (request: WeekGroceriesReviewRequest) {
    const current = yield* snapshot(request, yield* lists.get(request.listId));

    if (!request.pantryExcludedIds.every((id) => current.textById.has(id))) {
      return yield* new InvalidWeekGroceries({ reason: "pantry" });
    }

    return current.review;
  });

  const commit = Effect.fn(function* (request: WeekGroceriesCommit) {
    const { requestId, start, listId, reviewVersion, pantryExcludedIds, selectedIds } = request;
    const hash = yield* fingerprint([start, listId, reviewVersion, pantryExcludedIds, selectedIds]);

    return yield* receipts.commit(
      requestId,
      hash,
      Effect.gen(function* () {
        yield* dinners.lockGroceriesPlan;

        const added = selectedIds.map((ingredientId) => ({
          ingredientId,
          itemId: SecureRandom.uuidV4Unsafe(),
        }));

        yield* lists.addReviewedItems(listId, (list) =>
          Effect.gen(function* () {
            const current = yield* snapshot(request, list);

            if (current.review.reviewVersion !== reviewVersion)
              return yield* new WeekGroceriesChanged({ listId });

            if (!pantryExcludedIds.every((id) => current.textById.has(id))) {
              return yield* new InvalidWeekGroceries({ reason: "pantry" });
            }

            return yield* Effect.forEach(added, ({ ingredientId, itemId }) => {
              const text = current.textById.get(ingredientId);

              if (text === undefined || current.pantry.has(ingredientId)) {
                return Effect.fail(new InvalidWeekGroceries({ reason: "selection" }));
              }

              return Effect.succeed({ id: itemId, text });
            });
          }),
        );

        return { listId, added };
      }),
    );
  });

  return { review, commit };
});

export class WeekGroceriesService extends Context.Service<
  WeekGroceriesService,
  Effect.Success<typeof makeWeekGroceriesService>
>()("@fridgedoor/server/WeekGroceriesService") {
  static readonly layer = Layer.effect(this, makeWeekGroceriesService).pipe(
    Layer.provide(Digest.layerWebCrypto),
  );
}
