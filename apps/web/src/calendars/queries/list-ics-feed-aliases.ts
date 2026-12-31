import { IcsFeedAlias } from "@fridgedoor/domain/ics-feed-aliases";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { CalendarFeedsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";

export class IcsFeedAliasesReadFailed extends Schema.TaggedError<
  IcsFeedAliasesReadFailed,
  { readonly brand: unique symbol }
>()("IcsFeedAliasesReadFailed", {}) {}

export class ListIcsFeedAliases extends Query.Service<ListIcsFeedAliases>()(
  "calendar/ListIcsFeedAliases",
  {
    success: Schema.Array(IcsFeedAlias),
    error: IcsFeedAliasesReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarFeedsApi,
      (api) => () =>
        api.icsFeedAliases.list().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError(() => new IcsFeedAliasesReadFailed()),
        ),
    ),
  );
}
