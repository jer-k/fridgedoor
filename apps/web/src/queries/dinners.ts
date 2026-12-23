import { DateString } from "@fridgedoor/calendar/model";
import { DinnerDay, Meal, MealId } from "@fridgedoor/domain/dinners";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "../services/api.ts";
import {
  permanentReadError,
  readFailureKind,
  readFailureKindFields,
  retryFailedRead,
} from "./retry-failed-read.ts";

export class DinnerReadFailed extends Schema.TaggedError<
  DinnerReadFailed,
  { readonly brand: unique symbol }
>()("DinnerReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}

export class ListDinnerDays extends Query.Service<ListDinnerDays>()("dinners/ListDinnerDays", {
  args: { from: DateString, to: DateString },
  success: Schema.Array(DinnerDay),
  error: DinnerReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      (api) => (query) =>
        api.dinners.list({ query }).pipe(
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

export class GetDinnerDay extends Query.Service<GetDinnerDay>()("dinners/GetDinnerDay", {
  args: { date: DateString },
  success: DinnerDay,
  error: DinnerReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      (api) => (params) =>
        api.dinners.get({ params }).pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError((error) => new DinnerReadFailed(readFailureKind(error))),
        ),
    ),
  );
}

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

/** A reopened editor reads the recipe anew before reporting a peer revision. */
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
