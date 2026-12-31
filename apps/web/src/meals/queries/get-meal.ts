import { Meal, MealId } from "@fridgedoor/domain/dinners";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { DinnerReadFailed } from "./dinner-read-failed.ts";

export class GetMeal extends Query.Service<GetMeal>()("dinners/GetMeal", {
  args: { mealId: MealId },
  success: Meal,
  error: DinnerReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
  idleTimeToLive: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      (api) => (params) =>
        api.meals.get({ params }).pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError(
            (error) =>
              new DinnerReadFailed({
                ...readFailureKind(error),
                permanent: permanentReadError(error),
              }),
          ),
        ),
    ),
  );
}
