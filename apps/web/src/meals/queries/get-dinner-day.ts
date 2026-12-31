import { DateString } from "@fridgedoor/calendar/model";
import { DinnerDay } from "@fridgedoor/domain/dinners";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { MealsApi } from "#api/services/api";
import { readFailureKind, retryFailedRead } from "#api/queries/retry-failed-read";
import { DinnerReadFailed } from "./dinner-read-failed.ts";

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
