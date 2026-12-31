import { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { HouseholdTimeZoneApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";

export class GetHouseholdTimeZone extends Query.Service<GetHouseholdTimeZone>()(
  "household/GetHouseholdTimeZone",
  {
    success: HouseholdTimeZone,
    error: Schema.Literal("unavailable"),
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      HouseholdTimeZoneApi,
      ({ householdTimeZone }) =>
        () =>
          householdTimeZone.get().pipe(
            Effect.timeout("5 seconds"),
            Effect.mapError(() => "unavailable" as const),
          ),
    ),
  );
}
