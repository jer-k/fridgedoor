import { WeekGroceriesReview, WeekGroceriesReviewRequest } from "@fridgedoor/domain/dinners";
import { Effect, Predicate, Schema } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "../services/api.ts";

export class GetWeekGroceries extends Query.Service<GetWeekGroceries>()("meals/GetWeekGroceries", {
  args: {
    start: WeekGroceriesReviewRequest.fields.start,
    listId: WeekGroceriesReviewRequest.fields.listId,
  },
  success: WeekGroceriesReview,
  error: Schema.Literals(["missing", "unavailable"]),
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      ({ dinners }) =>
        (args) =>
          dinners.reviewWeekGroceries({ payload: { ...args, pantryExcludedIds: [] } }).pipe(
            Effect.timeout("10 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged("NotFound")(error) ? "missing" : "unavailable",
            ),
          ),
    ),
  );
}
