import {
  PreparationChecklist,
  PreparationListQuery,
} from "@fridgedoor/domain/departure-preparation";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { DeparturePreparationApi } from "#api/services/api";
import { CalendarReadFailed } from "./calendar-read-failed.ts";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";

export class ListDeparturePreparation extends Query.Service<ListDeparturePreparation>()(
  "calendar/ListDeparturePreparation",
  {
    args: PreparationListQuery.fields,
    success: Schema.Array(PreparationChecklist),
    error: CalendarReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      DeparturePreparationApi,
      (api) => (query) =>
        api.departurePreparation.list({ query }).pipe(
          Effect.timeout("4 seconds"),
          Effect.mapError(
            (error) =>
              new CalendarReadFailed({
                ...readFailureKind(error),
                permanent: permanentReadError(error),
              }),
          ),
        ),
    ),
  );
}
