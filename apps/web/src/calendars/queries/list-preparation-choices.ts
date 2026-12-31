import {
  PreparationChoices,
  PreparationChoicesQuery,
} from "@fridgedoor/domain/departure-preparation";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DeparturePreparationApi } from "#api/services/api";
import { CalendarReadFailed } from "./calendar-read-failed.ts";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { GetDeparturePreparation } from "./get-departure-preparation.ts";

export class ListPreparationChoices extends Query.Service<ListPreparationChoices>()(
  "calendar/ListPreparationChoices",
  {
    args: { params: GetDeparturePreparation.args, query: PreparationChoicesQuery },
    success: PreparationChoices,
    error: CalendarReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      DeparturePreparationApi,
      (api) => (request) =>
        api.departurePreparation.choices(request).pipe(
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
