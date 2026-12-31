import { DateString } from "@fridgedoor/calendar/model";
import { DinnerDay } from "@fridgedoor/domain/dinners";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { DinnerReadFailed } from "./dinner-read-failed.ts";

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
