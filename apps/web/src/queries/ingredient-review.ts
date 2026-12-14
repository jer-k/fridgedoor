import { Meal, MealId } from "@fridgedoor/domain/dinners";
import { ListId, SharedList, SharedListDetail } from "@fridgedoor/domain/lists";
import { Effect, Predicate, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi, MealsApi } from "../services/api.ts";

const ReadError = Schema.Literals(["missing", "unavailable"]);

export class ListIngredientDestinations extends Query.Service<ListIngredientDestinations>()(
  "ingredient-review/ListDestinations",
  { success: Schema.Array(SharedList), error: ReadError, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(ListsApi, (api) => () => api.lists.list().pipe(Effect.mapError(readError))),
  );
}

export class GetIngredientDestination extends Query.Service<GetIngredientDestination>()(
  "ingredient-review/GetDestination",
  { args: { listId: ListId }, success: SharedListDetail, error: ReadError, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => (params) => api.lists.get({ params }).pipe(Effect.mapError(readError)),
    ),
  );
}

export class GetIngredientMeal extends Query.Service<GetIngredientMeal>()(
  "ingredient-review/GetMeal",
  { args: { mealId: MealId }, success: Meal, error: ReadError, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      (api) => (params) => api.meals.get({ params }).pipe(Effect.mapError(readError)),
    ),
  );
}

function readError(error: { readonly _tag: string }): typeof ReadError.Type {
  return Predicate.isTagged(error, "NotFound") ? "missing" : "unavailable";
}
