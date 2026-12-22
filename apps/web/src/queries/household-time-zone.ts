import { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { HouseholdTimeZoneApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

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
            Effect.timeout("6 seconds"),
            Effect.mapError(() => "unavailable" as const),
          ),
    ),
  );
}
