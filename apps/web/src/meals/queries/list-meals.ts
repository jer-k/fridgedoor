import { Meal } from "@fridgedoor/domain/dinners";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "#api/services/api";
import { readFailureKind, retryFailedRead } from "#api/queries/retry-failed-read";
import { DinnerReadFailed } from "./dinner-read-failed.ts";

export class ListMeals extends Query.Service<ListMeals>()("dinners/ListMeals", {
  success: Schema.Array(Meal),
  error: DinnerReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      (api) => () =>
        api.meals.list().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError((error) => new DinnerReadFailed(readFailureKind(error))),
        ),
    ),
  );
}
