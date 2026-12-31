import { Meal, MealId } from "@fridgedoor/domain/dinners";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { ReadError, readError } from "./ingredient-read.ts";

export class GetIngredientMeal extends Query.Service<GetIngredientMeal>()(
  "ingredient-review/GetMeal",
  {
    args: { mealId: MealId },
    success: Meal,
    error: ReadError,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      (api) => (params) =>
        api.meals.get({ params }).pipe(Effect.timeout("30 seconds"), Effect.mapError(readError)),
    ),
  );
}
