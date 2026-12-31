import { DeparturePreparation } from "@fridgedoor/domain/departure-preparation";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DeparturePreparationApi } from "#api/services/api";
import { CalendarReadFailed } from "./calendar-read-failed.ts";
import { GetEventTravel } from "./get-event-travel.ts";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";

export class GetDeparturePreparation extends Query.Service<GetDeparturePreparation>()(
  "calendar/GetDeparturePreparation",
  {
    args: GetEventTravel.args.fields,
    success: DeparturePreparation,
    error: CalendarReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      DeparturePreparationApi,
      (api) => (params) =>
        api.departurePreparation.get({ params }).pipe(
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
