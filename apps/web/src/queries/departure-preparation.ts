import {
  DeparturePreparation,
  PreparationChecklist,
  PreparationChoices,
  PreparationChoicesQuery,
  PreparationListQuery,
} from "@fridgedoor/domain/departure-preparation";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { DeparturePreparationApi } from "../services/api.ts";
import { CalendarReadFailed } from "./calendar.ts";
import { GetEventTravel } from "./travel.ts";
import { permanentReadError, readFailureKind, retryFailedRead } from "./retry-failed-read.ts";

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
          Effect.timeout("6 seconds"),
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
          Effect.timeout("6 seconds"),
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
          Effect.timeout("6 seconds"),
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
