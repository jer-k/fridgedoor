import { WeekGroceriesReview, WeekGroceriesReviewRequest } from "@fridgedoor/domain/dinners";
import { Effect, Predicate, Schema } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";

export class GetWeekGroceries extends Query.Service<GetWeekGroceries>()("meals/GetWeekGroceries", {
  args: {
    start: WeekGroceriesReviewRequest.fields.start,
    listId: WeekGroceriesReviewRequest.fields.listId,
  },
  success: WeekGroceriesReview,
  error: Schema.Literals(["missing", "invalid", "unavailable"]),
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      ({ dinners }) =>
        (args) =>
          dinners.reviewWeekGroceries({ payload: { ...args, pantryExcludedIds: [] } }).pipe(
            Effect.timeout("10 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged("NotFound")(error)
                ? "missing"
                : Predicate.isTagged(error, "InvalidWeekGroceries")
                  ? "invalid"
                  : "unavailable",
            ),
          ),
    ),
  );
}
